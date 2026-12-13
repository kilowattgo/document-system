import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Pool, PoolClient, QueryResultRow, types } from 'pg';
import * as bcrypt from 'bcryptjs';

// Parse PostgreSQL NUMERIC (OID 1700) and INT8 (OID 20) as JS numbers
types.setTypeParser(1700, (val: string) => parseFloat(val));
types.setTypeParser(20, (val: string) => Number(val));

export type SqlRunner = Pick<Pool | PoolClient, 'query'>;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private pool!: Pool;
  private readonly connectionString: string;

  constructor() {
    this.connectionString =
      process.env.DATABASE_URL ||
      'postgresql://billing_user:billing_pass@localhost:5438/taweesak_billing';
  }

  async onModuleInit(): Promise<void> {
    this.pool = new Pool({
      connectionString: this.connectionString,
      max: 15,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    });
    await this.createSchema();
    await this.seedDefaults();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
    }
  }

  get db(): Pool {
    return this.pool;
  }

  async query<T extends QueryResultRow = Record<string, any>>(
    sql: string,
    params: unknown[] = [],
    runner?: SqlRunner,
  ): Promise<T[]> {
    const target = runner ?? this.pool;
    const res = await target.query<T>(sql, params);
    return res.rows;
  }

  async queryOne<T extends QueryResultRow = Record<string, any>>(
    sql: string,
    params: unknown[] = [],
    runner?: SqlRunner,
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params, runner);
    return rows[0] ?? null;
  }

  async runInTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async createSchema(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS companies (
        id SERIAL PRIMARY KEY,
        name_th TEXT NOT NULL,
        name_en TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        tax_id TEXT NOT NULL DEFAULT '',
        branch TEXT NOT NULL DEFAULT 'สำนักงานใหญ่',
        tel TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        invoice_prefix TEXT NOT NULL DEFAULT 'IV',
        bill_prefix TEXT NOT NULL DEFAULT 'RE',
        default_vat_rate NUMERIC(5,2) NOT NULL DEFAULT 7,
        default_notes TEXT NOT NULL DEFAULT '',
        logo_data_url TEXT NOT NULL DEFAULT '',
        signature_data_url TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS customers (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        address TEXT NOT NULL DEFAULT '',
        tax_id TEXT NOT NULL DEFAULT '',
        branch_type TEXT NOT NULL DEFAULT 'head_office' CHECK (branch_type IN ('head_office', 'branch')),
        branch_code TEXT NOT NULL DEFAULT '',
        credit_term_days INTEGER NOT NULL DEFAULT 30,
        contact_name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        unit TEXT NOT NULL DEFAULT 'ชิ้น',
        default_price NUMERIC(14,2) NOT NULL DEFAULT 0,
        tax_category TEXT NOT NULL DEFAULT 'vat' CHECK (tax_category IN ('vat', 'zero', 'exempt')),
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS document_sequences (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES companies(id),
        document_type TEXT NOT NULL CHECK (document_type IN ('invoice', 'bill')),
        period TEXT NOT NULL,
        last_number INTEGER NOT NULL DEFAULT 0,
        UNIQUE (company_id, document_type, period)
      );

      CREATE TABLE IF NOT EXISTS invoices (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES companies(id),
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        number TEXT,
        draft_ref TEXT NOT NULL,
        po_number TEXT NOT NULL DEFAULT '',
        issue_date TEXT NOT NULL,
        due_date TEXT NOT NULL DEFAULT '',
        credit_term_days INTEGER NOT NULL DEFAULT 30,
        billing_period TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'cancelled')),
        payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid')),
        vat_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK (vat_mode IN ('exclusive', 'inclusive', 'zero', 'exempt')),
        vat_rate NUMERIC(5,2) NOT NULL DEFAULT 7,
        wht_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
        invoice_discount NUMERIC(14,2) NOT NULL DEFAULT 0,
        subtotal NUMERIC(14,2) NOT NULL DEFAULT 0,
        taxable_base NUMERIC(14,2) NOT NULL DEFAULT 0,
        vat_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
        wht_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        net_total NUMERIC(14,2) NOT NULL DEFAULT 0,
        paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        amount_in_words_th TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        cancel_reason TEXT NOT NULL DEFAULT '',
        customer_snapshot TEXT NOT NULL DEFAULT '{}',
        company_snapshot TEXT NOT NULL DEFAULT '{}',
        pdf_path TEXT NOT NULL DEFAULT '',
        created_by INTEGER REFERENCES users(id),
        issued_by INTEGER REFERENCES users(id),
        issued_at TIMESTAMPTZ,
        cancelled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, number)
      );

      CREATE TABLE IF NOT EXISTS invoice_items (
        id SERIAL PRIMARY KEY,
        invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        line_no INTEGER NOT NULL,
        product_id INTEGER REFERENCES products(id),
        description TEXT NOT NULL,
        qty NUMERIC(14,4) NOT NULL DEFAULT 1,
        unit TEXT NOT NULL DEFAULT 'ชิ้น',
        unit_price NUMERIC(14,2) NOT NULL DEFAULT 0,
        discount NUMERIC(14,2) NOT NULL DEFAULT 0,
        amount NUMERIC(14,2) NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS bills (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES companies(id),
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        number TEXT,
        draft_ref TEXT NOT NULL,
        issue_date TEXT NOT NULL,
        payment_date TEXT NOT NULL,
        tax_point_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'cancelled')),
        vat_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK (vat_mode IN ('exclusive', 'inclusive', 'zero', 'exempt')),
        vat_rate NUMERIC(5,2) NOT NULL DEFAULT 7,
        subtotal NUMERIC(14,2) NOT NULL DEFAULT 0,
        vat_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
        wht_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        net_received_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        amount_in_words_th TEXT NOT NULL DEFAULT '',
        payment_method TEXT NOT NULL DEFAULT 'transfer' CHECK (payment_method IN ('cash', 'transfer', 'cheque')),
        cash_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        transfer_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        cheque_bank TEXT NOT NULL DEFAULT '',
        cheque_number TEXT NOT NULL DEFAULT '',
        cheque_date TEXT NOT NULL DEFAULT '',
        cheque_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        payment_reference TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        cancel_reason TEXT NOT NULL DEFAULT '',
        customer_snapshot TEXT NOT NULL DEFAULT '{}',
        company_snapshot TEXT NOT NULL DEFAULT '{}',
        pdf_path TEXT NOT NULL DEFAULT '',
        created_by INTEGER REFERENCES users(id),
        issued_by INTEGER REFERENCES users(id),
        issued_at TIMESTAMPTZ,
        cancelled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, number)
      );

      CREATE TABLE IF NOT EXISTS bill_items (
        id SERIAL PRIMARY KEY,
        bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        line_no INTEGER NOT NULL,
        invoice_id INTEGER REFERENCES invoices(id),
        invoice_number TEXT NOT NULL DEFAULT '',
        invoice_date TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL,
        amount NUMERIC(14,2) NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        username TEXT NOT NULL DEFAULT '',
        entity_type TEXT NOT NULL,
        entity_id INTEGER NOT NULL,
        action TEXT NOT NULL,
        change_summary TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS idempotency_keys (
        key TEXT PRIMARY KEY,
        endpoint TEXT NOT NULL,
        response_json TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE document_sequences DROP CONSTRAINT IF EXISTS document_sequences_document_type_check;
      ALTER TABLE document_sequences ADD CONSTRAINT document_sequences_document_type_check CHECK (document_type IN ('invoice', 'bill', 'transaction'));

      CREATE TABLE IF NOT EXISTS suppliers (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        tax_id TEXT NOT NULL DEFAULT '',
        contact_name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS sales_transactions (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL REFERENCES companies(id),
        customer_id INTEGER NOT NULL REFERENCES customers(id),
        ref_code TEXT NOT NULL,
        transaction_date TEXT NOT NULL,
        po_number TEXT NOT NULL DEFAULT '',
        delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'purchased', 'delivered', 'cancelled')),
        delivery_date TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'cancelled')),
        vat_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK (vat_mode IN ('exclusive', 'inclusive', 'zero', 'exempt')),
        vat_rate NUMERIC(5,2) NOT NULL DEFAULT 7,
        wht_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
        invoice_discount NUMERIC(14,2) NOT NULL DEFAULT 0,
        sales_subtotal NUMERIC(14,2) NOT NULL DEFAULT 0,
        sales_vat_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        sales_grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
        total_expense_net NUMERIC(14,2) NOT NULL DEFAULT 0,
        total_input_vat NUMERIC(14,2) NOT NULL DEFAULT 0,
        total_expense_gross NUMERIC(14,2) NOT NULL DEFAULT 0,
        gross_profit NUMERIC(14,2) NOT NULL DEFAULT 0,
        profit_margin NUMERIC(8,2),
        notes TEXT NOT NULL DEFAULT '',
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (company_id, ref_code)
      );

      CREATE TABLE IF NOT EXISTS sales_transaction_items (
        id SERIAL PRIMARY KEY,
        transaction_id INTEGER NOT NULL REFERENCES sales_transactions(id) ON DELETE CASCADE,
        line_no INTEGER NOT NULL,
        product_id INTEGER REFERENCES products(id),
        description TEXT NOT NULL,
        qty NUMERIC(14,4) NOT NULL DEFAULT 1,
        unit TEXT NOT NULL DEFAULT 'ชิ้น',
        unit_price NUMERIC(14,2) NOT NULL DEFAULT 0,
        discount NUMERIC(14,2) NOT NULL DEFAULT 0,
        amount NUMERIC(14,2) NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS purchase_expenses (
        id SERIAL PRIMARY KEY,
        transaction_id INTEGER NOT NULL REFERENCES sales_transactions(id) ON DELETE CASCADE,
        line_no INTEGER NOT NULL,
        supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
        supplier_name TEXT NOT NULL DEFAULT '',
        expense_date TEXT NOT NULL DEFAULT '',
        doc_no TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        payer_name TEXT NOT NULL DEFAULT '',
        fund_source TEXT NOT NULL DEFAULT 'central' CHECK (fund_source IN ('personal', 'central')),
        vat_mode TEXT NOT NULL DEFAULT 'none' CHECK (vat_mode IN ('none', 'exclusive', 'inclusive')),
        vat_rate NUMERIC(5,2) NOT NULL DEFAULT 7,
        net_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        vat_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        gross_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        vat_eligible BOOLEAN NOT NULL DEFAULT TRUE,
        notes TEXT NOT NULL DEFAULT ''
      );

      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS transaction_id INTEGER REFERENCES sales_transactions(id) ON DELETE SET NULL;

      CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status, payment_status);
      CREATE INDEX IF NOT EXISTS idx_invoices_issue_date ON invoices(issue_date);
      CREATE INDEX IF NOT EXISTS idx_invoices_transaction ON invoices(transaction_id);
      CREATE INDEX IF NOT EXISTS idx_sales_tx_customer ON sales_transactions(customer_id);
      CREATE INDEX IF NOT EXISTS idx_sales_tx_date ON sales_transactions(transaction_date);
      CREATE INDEX IF NOT EXISTS idx_purchase_exp_tx ON purchase_expenses(transaction_id);
      CREATE INDEX IF NOT EXISTS idx_bills_customer ON bills(customer_id);
      CREATE INDEX IF NOT EXISTS idx_bills_status ON bills(status);
      CREATE INDEX IF NOT EXISTS idx_bill_items_invoice ON bill_items(invoice_id);
      CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
    `);
  }

  private readAssetAsDataUrl(filename: string): string {
    const candidates = [
      path.resolve(process.cwd(), 'assets', filename),
      path.resolve(__dirname, '..', '..', 'assets', filename),
    ];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        const buf = fs.readFileSync(file);
        return `data:image/png;base64,${buf.toString('base64')}`;
      }
    }
    return '';
  }

  private async seedDefaults(): Promise<void> {
    const companyCount = await this.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM companies');
    if (!companyCount || companyCount.cnt === 0) {
      const logoDataUrl = this.readAssetAsDataUrl('company-logo.png');
      const signatureDataUrl = this.readAssetAsDataUrl('company-signature.png');
      const defaultNotes = [
        '1. กรณีชำระเงินโดยเช็คกรุณาสั่งจ่ายเช็คขีดคร่อมในนาม "ร้านทวีศักดิ๋ ฮาร์ทแวร์" เท่านั้น',
        '2. บริษัทฯ ขอสงวนสิทธิ์ในการแก้ไขใบกำกับภาษีภายใน 7 วัน นับจากวันที่ระบุในใบกำกับภาษี (ผิด ตก ยกเว้น E. & OE.)',
      ].join('\n');

      await this.pool.query(
        `INSERT INTO companies (
          name_th, name_en, address, tax_id, branch, tel, email,
          invoice_prefix, bill_prefix, default_vat_rate, default_notes,
          logo_data_url, signature_data_url
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          'ร้าน ทวีศักดิ๋ ฮาร์ทแวร์',
          'TAWEESAK HARDWARE',
          'เลขที่ 360/5 ซอยเขมาเนรมิต แขวงบางซื่อ เขตบางซื่อ กรุงเทพ 10800',
          '3461000261876',
          'สำนักงานใหญ่',
          '0936915293',
          'taweesakhardware@gmail.com',
          'IV',
          'RE',
          7,
          defaultNotes,
          logoDataUrl,
          signatureDataUrl,
        ],
      );
    }

    const userCount = await this.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users');
    if (!userCount || userCount.cnt === 0) {
      const users: Array<[string, string, string, string]> = [
        ['admin', 'ผู้ดูแลระบบ (Admin)', bcrypt.hashSync('admin1234', 10), 'admin'],
        ['operator', 'เจ้าหน้าที่ออกบิล (Operator)', bcrypt.hashSync('operator1234', 10), 'operator'],
        ['viewer', 'ผู้ตรวจสอบ (Viewer)', bcrypt.hashSync('viewer1234', 10), 'viewer'],
      ];
      for (const u of users) {
        await this.pool.query(
          'INSERT INTO users (username, display_name, password_hash, role, active) VALUES ($1, $2, $3, $4, TRUE)',
          u,
        );
      }
    }

    const customerCount = await this.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM customers');
    if (!customerCount || customerCount.cnt === 0) {
      await this.pool.query(
        `INSERT INTO customers (
          code, name, address, tax_id, branch_type, branch_code, credit_term_days, contact_name, phone, email, active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)`,
        [
          'CUST-001',
          'บริษัท เดอะสลิล ริเวอร์ไซด์ จำกัด',
          '2052/7-9 ซอยเจริญกรุง 72/1 ถนนเจริญกรุง แขวงวัดพระยาไกร เขตบางคอแหลม กทม 10120',
          '0105561048511',
          'head_office',
          '',
          30,
          'ฝ่ายจัดซื้อ / บัญชี',
          '',
          '',
        ],
      );
    }

    const productCount = await this.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM products');
    if (!productCount || productCount.cnt === 0) {
      const prods: Array<[string, string, string, string, number, string]> = [
        ['HW-001', 'หลอดไฟตู้เย็นไฟบ้าน 220v แสงขาว/วอร์ม แสงวอร์ม 3000K', 'หลอดไฟตู้เย็น 220V 3000K', 'หลอด', 87.0, 'vat'],
        ['HW-002', 'อะคริลิกยาแนว TOA รุ่น 303 ขนาด 280 มล. สีขาว', 'อะคริลิกยาแนว TOA 303 สีขาว', 'หลอด', 63.0, 'vat'],
        ['HW-003', 'ซิลิโคน สีเทา', 'ซิลิโคนยาแนว สีเทา', 'หลอด', 140.0, 'vat'],
      ];
      for (const p of prods) {
        await this.pool.query(
          'INSERT INTO products (code, name, description, unit, default_price, tax_category, active) VALUES ($1, $2, $3, $4, $5, $6, TRUE)',
          p,
        );
      }
    }
  }
}
