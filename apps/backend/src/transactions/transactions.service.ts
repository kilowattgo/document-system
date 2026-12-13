import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ExpenseVatMode,
  VatMode,
  calculateTransactionTotals,
} from '../common/billing-math';
import { DatabaseService, SqlRunner } from '../database/database.service';
import { InvoiceItemDto, InvoicesService } from '../invoices/invoices.service';

export interface TransactionExpenseDto {
  supplierId?: number | null;
  supplierName?: string;
  expenseDate?: string;
  docNo?: string;
  description: string;
  payerName?: string;
  fundSource?: 'personal' | 'central';
  vatMode?: ExpenseVatMode;
  vatRate?: number;
  amount: number;
  vatEligible?: boolean;
  notes?: string;
}

export interface SalesTransactionDto {
  customerId: number;
  transactionDate: string;
  poNumber: string;
  deliveryStatus?: 'pending' | 'purchased' | 'delivered' | 'cancelled';
  deliveryDate?: string;
  status?: 'draft' | 'active';
  vatMode?: VatMode;
  vatRate?: number;
  whtRate?: number;
  invoiceDiscount?: number;
  notes?: string;
  items: InvoiceItemDto[];
  expenses?: TransactionExpenseDto[];
}

@Injectable()
export class TransactionsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly invoicesService: InvoicesService,
  ) {}

  private async getCompany(runner?: SqlRunner): Promise<Record<string, any>> {
    const row = await this.dbService.queryOne('SELECT * FROM companies ORDER BY id ASC LIMIT 1', [], runner);
    if (!row) throw new NotFoundException('ไม่พบข้อมูลบริษัท');
    return row;
  }

  private async getCustomer(id: number, runner?: SqlRunner): Promise<Record<string, any>> {
    const row = await this.dbService.queryOne('SELECT * FROM customers WHERE id = $1', [id], runner);
    if (!row) throw new NotFoundException('ไม่พบข้อมูลลูกค้า');
    return row;
  }

  private async nextRefCode(companyId: number, txDate: string, runner: SqlRunner): Promise<string> {
    const m = txDate.match(/^(\d{4})-(\d{2})/);
    const period = m ? `${m[1]}${m[2]}` : new Date().toISOString().slice(0, 7).replace('-', '');
    while (true) {
      const row = await this.dbService.queryOne<{ last_number: number }>(
        `INSERT INTO document_sequences (company_id, document_type, period, last_number)
         VALUES ($1, 'transaction', $2, 1)
         ON CONFLICT (company_id, document_type, period)
         DO UPDATE SET last_number = document_sequences.last_number + 1
         RETURNING last_number`,
        [companyId, period],
        runner,
      );
      const candidate = `TX${period}${String(Number(row!.last_number)).padStart(4, '0')}`;
      const used = await this.dbService.queryOne<{ id: number }>(
        'SELECT id FROM sales_transactions WHERE company_id = $1 AND ref_code = $2',
        [companyId, candidate],
        runner,
      );
      if (!used) return candidate;
    }
  }

  private async resolveSupplierName(
    exp: TransactionExpenseDto,
    runner: SqlRunner,
  ): Promise<{ supplierId: number | null; supplierName: string }> {
    const rawName = (exp.supplierName ?? '').trim();
    if (exp.supplierId && Number(exp.supplierId) > 0) {
      const sup = await this.dbService.queryOne<{ id: number; name: string }>(
        'SELECT id, name FROM suppliers WHERE id = $1',
        [Number(exp.supplierId)],
        runner,
      );
      if (sup) {
        return { supplierId: Number(sup.id), supplierName: rawName || sup.name };
      }
    }
    return { supplierId: null, supplierName: rawName };
  }

  async list(query: {
    q?: string;
    status?: string;
    deliveryStatus?: string;
    customerId?: string;
    payer?: string;
    invoiced?: string;
    dateFrom?: string;
    dateTo?: string;
    sortBy?: string;
    sortDir?: string;
    page?: string;
    pageSize?: string;
  }) {
    const conditions: string[] = [];
    const args: unknown[] = [];
    const addParam = (val: unknown) => {
      args.push(val);
      return `$${args.length}`;
    };

    if (query.q && query.q.trim()) {
      const p = addParam(`%${query.q.trim()}%`);
      conditions.push(
        `(t.ref_code ILIKE ${p} OR t.po_number ILIKE ${p} OR c.name ILIKE ${p} OR COALESCE(inv.number, inv.draft_ref, '') ILIKE ${p} OR EXISTS (SELECT 1 FROM sales_transaction_items si WHERE si.transaction_id = t.id AND si.description ILIKE ${p}))`,
      );
    }
    if (query.status && query.status !== 'all') {
      conditions.push(`t.status = ${addParam(query.status)}`);
    }
    if (query.deliveryStatus && query.deliveryStatus !== 'all') {
      conditions.push(`t.delivery_status = ${addParam(query.deliveryStatus)}`);
    }
    if (query.customerId) {
      conditions.push(`t.customer_id = ${addParam(Number(query.customerId))}`);
    }
    if (query.payer && query.payer.trim()) {
      const p = addParam(query.payer.trim());
      conditions.push(
        `EXISTS (SELECT 1 FROM purchase_expenses pe WHERE pe.transaction_id = t.id AND TRIM(pe.payer_name) = ${p})`,
      );
    }
    if (query.invoiced === 'yes') {
      conditions.push('inv.id IS NOT NULL');
    } else if (query.invoiced === 'no') {
      conditions.push('inv.id IS NULL');
    }
    if (query.dateFrom) {
      conditions.push(`t.transaction_date >= ${addParam(query.dateFrom)}`);
    }
    if (query.dateTo) {
      conditions.push(`t.transaction_date <= ${addParam(query.dateTo)}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortMap: Record<string, string> = {
      ref_code: 't.ref_code',
      transaction_date: 't.transaction_date',
      customer_name: 'c.name',
      sales_subtotal: 't.sales_subtotal',
      total_expense_gross: 't.total_expense_gross',
      gross_profit: 't.gross_profit',
      id: 't.id',
    };
    const sortCol = sortMap[query.sortBy || 'id'] || 't.id';
    const sortDir = query.sortDir === 'asc' ? 'ASC' : 'DESC';

    const pageSizeRaw = Number(query.pageSize) || 10;
    const pageSize = [10, 25, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 10;
    const page = Math.max(1, Number(query.page) || 1);

    const invJoin = `LEFT JOIN LATERAL (
      SELECT i.id, i.number, i.draft_ref, i.status, i.payment_status, i.issue_date
      FROM invoices i
      WHERE i.transaction_id = t.id AND i.status != 'cancelled'
      ORDER BY i.id DESC
      LIMIT 1
    ) inv ON TRUE`;

    const totalRow = await this.dbService.queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total
       FROM sales_transactions t
       JOIN customers c ON c.id = t.customer_id
       ${invJoin}
       ${where}`,
      args,
    );

    const total = Number(totalRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const pLimit = `$${args.length + 1}`;
    const pOffset = `$${args.length + 2}`;

    const rows = await this.dbService.query(
      `SELECT t.*, c.name AS customer_name,
        inv.id AS invoice_id, inv.number AS invoice_number, inv.draft_ref AS invoice_draft_ref,
        inv.status AS invoice_status, inv.payment_status AS invoice_payment_status, inv.issue_date AS invoice_issue_date,
        (SELECT STRING_AGG(si.description, ', ' ORDER BY si.line_no) FROM sales_transaction_items si WHERE si.transaction_id = t.id) AS item_summary,
        (SELECT STRING_AGG(DISTINCT NULLIF(TRIM(pe.payer_name), ''), ', ') FROM purchase_expenses pe WHERE pe.transaction_id = t.id) AS payers
       FROM sales_transactions t
       JOIN customers c ON c.id = t.customer_id
       ${invJoin}
       ${where}
       ORDER BY ${sortCol} ${sortDir}, t.id DESC
       LIMIT ${pLimit} OFFSET ${pOffset}`,
      [...args, pageSize, offset],
    );

    return { items: rows, total, page: safePage, pageSize, totalPages };
  }

  async getById(id: number, runner?: SqlRunner): Promise<Record<string, any>> {
    const tx = await this.dbService.queryOne(
      `SELECT t.*, c.name AS customer_name, c.tax_id AS customer_tax_id
       FROM sales_transactions t
       JOIN customers c ON c.id = t.customer_id
       WHERE t.id = $1`,
      [id],
      runner,
    );
    if (!tx) throw new NotFoundException('ไม่พบรายการซื้อ-ขาย');

    const items = await this.dbService.query(
      'SELECT * FROM sales_transaction_items WHERE transaction_id = $1 ORDER BY line_no ASC',
      [id],
      runner,
    );

    const expenses = await this.dbService.query(
      'SELECT * FROM purchase_expenses WHERE transaction_id = $1 ORDER BY line_no ASC',
      [id],
      runner,
    );

    const linkedInvoice = await this.dbService.queryOne(
      `SELECT id, number, draft_ref, issue_date, status, payment_status, grand_total, paid_amount
       FROM invoices
       WHERE transaction_id = $1 AND status != 'cancelled'
       ORDER BY id DESC LIMIT 1`,
      [id],
      runner,
    );

    return { ...tx, items, expenses, linkedInvoice };
  }

  async create(dto: SalesTransactionDto, userId: number) {
    if (!dto.customerId) throw new BadRequestException('กรุณาเลือกลูกค้า');
    if (!(dto.poNumber ?? '').trim()) throw new BadRequestException('กรุณากรอก PO Number / เลขอ้างอิงลูกค้า');
    const validItems = (dto.items || []).filter((it) => (it.description ?? '').trim().length > 0);
    if (validItems.length === 0) throw new BadRequestException('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');

    const validExpenses = (dto.expenses || []).filter(
      (ex) => (ex.description ?? '').trim().length > 0 || Number(ex.amount) > 0,
    );

    const company = await this.getCompany();
    await this.getCustomer(dto.customerId);
    const txDate = (dto.transactionDate || '').trim() || new Date().toISOString().slice(0, 10);
    const vatRate = dto.vatRate !== undefined ? Number(dto.vatRate) : Number(company.default_vat_rate ?? 7);
    const vatMode: VatMode = dto.vatMode ?? 'exclusive';
    const deliveryStatus = ['pending', 'purchased', 'delivered', 'cancelled'].includes(String(dto.deliveryStatus))
      ? dto.deliveryStatus!
      : 'pending';
    const status = dto.status === 'draft' ? 'draft' : 'active';

    const totals = calculateTransactionTotals({
      items: validItems.map((it) => ({ qty: it.qty, unitPrice: it.unitPrice, discount: it.discount })),
      expenses: validExpenses.map((ex) => ({
        amount: ex.amount,
        vatMode: ex.vatMode,
        vatRate: ex.vatRate ?? vatRate,
        vatEligible: ex.vatEligible,
      })),
      invoiceDiscount: dto.invoiceDiscount,
      vatMode,
      vatRate,
      whtRate: dto.whtRate ?? 0,
    });

    return this.dbService.runInTransaction(async (client) => {
      const refCode = await this.nextRefCode(Number(company.id), txDate, client);
      const inserted = await this.dbService.queryOne<{ id: number }>(
        `INSERT INTO sales_transactions (
          company_id, customer_id, ref_code, transaction_date, po_number, delivery_status, delivery_date,
          status, vat_mode, vat_rate, wht_rate, invoice_discount,
          sales_subtotal, sales_vat_amount, sales_grand_total,
          total_expense_net, total_input_vat, total_expense_gross,
          gross_profit, profit_margin, notes, created_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
        RETURNING id`,
        [
          Number(company.id),
          Number(dto.customerId),
          refCode,
          txDate,
          dto.poNumber.trim(),
          deliveryStatus,
          (dto.deliveryDate ?? '').trim(),
          status,
          vatMode,
          totals.sales.vatRate,
          totals.sales.whtRate,
          totals.sales.invoiceDiscount,
          totals.sales.taxableBase,
          totals.sales.vatAmount,
          totals.sales.grandTotal,
          totals.totalExpenseNet,
          totals.totalInputVat,
          totals.totalExpenseGross,
          totals.grossProfit,
          totals.profitMargin,
          (dto.notes ?? '').trim(),
          userId,
        ],
        client,
      );

      const txId = Number(inserted!.id);
      for (let i = 0; i < validItems.length; i++) {
        const it = validItems[i];
        const calc = totals.sales.lines[i];
        const productId = await this.invoicesService.ensureProductForItem(it, calc.unitPrice, client);
        await client.query(
          `INSERT INTO sales_transaction_items (transaction_id, line_no, product_id, description, qty, unit, unit_price, discount, amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            txId,
            i + 1,
            productId,
            it.description.trim(),
            calc.qty,
            (it.unit ?? 'ชิ้น').trim() || 'ชิ้น',
            calc.unitPrice,
            calc.discount,
            calc.amount,
          ],
        );
      }

      for (let i = 0; i < validExpenses.length; i++) {
        const ex = validExpenses[i];
        const calcEx = totals.expenseLines[i];
        const sup = await this.resolveSupplierName(ex, client);
        const fundSource = ex.fundSource === 'personal' ? 'personal' : 'central';
        await client.query(
          `INSERT INTO purchase_expenses (
            transaction_id, line_no, supplier_id, supplier_name, expense_date, doc_no, description,
            payer_name, fund_source, vat_mode, vat_rate, net_amount, vat_amount, gross_amount, vat_eligible, notes
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [
            txId,
            i + 1,
            sup.supplierId,
            sup.supplierName,
            (ex.expenseDate ?? txDate).trim(),
            (ex.docNo ?? '').trim(),
            (ex.description ?? '').trim() || 'ต้นทุนซื้อ/ค่าใช้จ่าย',
            (ex.payerName ?? '').trim(),
            fundSource,
            calcEx.vatMode,
            calcEx.vatRate,
            calcEx.netAmount,
            calcEx.vatAmount,
            calcEx.grossAmount,
            calcEx.vatEligible,
            (ex.notes ?? '').trim(),
          ],
        );
      }

      return this.getById(txId, client);
    });
  }

  async update(id: number, dto: SalesTransactionDto) {
    const existing = await this.getById(id);
    if (existing.status === 'cancelled') {
      throw new BadRequestException('รายการที่ยกเลิกแล้วไม่สามารถแก้ไขได้');
    }
    if (!dto.customerId) throw new BadRequestException('กรุณาเลือกลูกค้า');
    if (!(dto.poNumber ?? '').trim()) throw new BadRequestException('กรุณากรอก PO Number / เลขอ้างอิงลูกค้า');
    const validItems = (dto.items || []).filter((it) => (it.description ?? '').trim().length > 0);
    if (validItems.length === 0) throw new BadRequestException('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');

    const validExpenses = (dto.expenses || []).filter(
      (ex) => (ex.description ?? '').trim().length > 0 || Number(ex.amount) > 0,
    );

    const company = await this.getCompany();
    await this.getCustomer(dto.customerId);
    const txDate = (dto.transactionDate || '').trim() || String(existing.transaction_date);
    const vatRate = dto.vatRate !== undefined ? Number(dto.vatRate) : Number(company.default_vat_rate ?? 7);
    const vatMode: VatMode = dto.vatMode ?? 'exclusive';
    const deliveryStatus = ['pending', 'purchased', 'delivered', 'cancelled'].includes(String(dto.deliveryStatus))
      ? dto.deliveryStatus!
      : String(existing.delivery_status || 'pending');
    const status = dto.status === 'draft' ? 'draft' : 'active';

    const totals = calculateTransactionTotals({
      items: validItems.map((it) => ({ qty: it.qty, unitPrice: it.unitPrice, discount: it.discount })),
      expenses: validExpenses.map((ex) => ({
        amount: ex.amount,
        vatMode: ex.vatMode,
        vatRate: ex.vatRate ?? vatRate,
        vatEligible: ex.vatEligible,
      })),
      invoiceDiscount: dto.invoiceDiscount,
      vatMode,
      vatRate,
      whtRate: dto.whtRate ?? 0,
    });

    return this.dbService.runInTransaction(async (client) => {
      await client.query(
        `UPDATE sales_transactions SET
          customer_id = $1, transaction_date = $2, po_number = $3, delivery_status = $4, delivery_date = $5,
          status = $6, vat_mode = $7, vat_rate = $8, wht_rate = $9, invoice_discount = $10,
          sales_subtotal = $11, sales_vat_amount = $12, sales_grand_total = $13,
          total_expense_net = $14, total_input_vat = $15, total_expense_gross = $16,
          gross_profit = $17, profit_margin = $18, notes = $19, updated_at = NOW()
         WHERE id = $20`,
        [
          Number(dto.customerId),
          txDate,
          dto.poNumber.trim(),
          deliveryStatus,
          (dto.deliveryDate ?? '').trim(),
          status,
          vatMode,
          totals.sales.vatRate,
          totals.sales.whtRate,
          totals.sales.invoiceDiscount,
          totals.sales.taxableBase,
          totals.sales.vatAmount,
          totals.sales.grandTotal,
          totals.totalExpenseNet,
          totals.totalInputVat,
          totals.totalExpenseGross,
          totals.grossProfit,
          totals.profitMargin,
          (dto.notes ?? '').trim(),
          id,
        ],
      );

      await client.query('DELETE FROM sales_transaction_items WHERE transaction_id = $1', [id]);
      for (let i = 0; i < validItems.length; i++) {
        const it = validItems[i];
        const calc = totals.sales.lines[i];
        const productId = await this.invoicesService.ensureProductForItem(it, calc.unitPrice, client);
        await client.query(
          `INSERT INTO sales_transaction_items (transaction_id, line_no, product_id, description, qty, unit, unit_price, discount, amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            i + 1,
            productId,
            it.description.trim(),
            calc.qty,
            (it.unit ?? 'ชิ้น').trim() || 'ชิ้น',
            calc.unitPrice,
            calc.discount,
            calc.amount,
          ],
        );
      }

      await client.query('DELETE FROM purchase_expenses WHERE transaction_id = $1', [id]);
      for (let i = 0; i < validExpenses.length; i++) {
        const ex = validExpenses[i];
        const calcEx = totals.expenseLines[i];
        const sup = await this.resolveSupplierName(ex, client);
        const fundSource = ex.fundSource === 'personal' ? 'personal' : 'central';
        await client.query(
          `INSERT INTO purchase_expenses (
            transaction_id, line_no, supplier_id, supplier_name, expense_date, doc_no, description,
            payer_name, fund_source, vat_mode, vat_rate, net_amount, vat_amount, gross_amount, vat_eligible, notes
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [
            id,
            i + 1,
            sup.supplierId,
            sup.supplierName,
            (ex.expenseDate ?? txDate).trim(),
            (ex.docNo ?? '').trim(),
            (ex.description ?? '').trim() || 'ต้นทุนซื้อ/ค่าใช้จ่าย',
            (ex.payerName ?? '').trim(),
            fundSource,
            calcEx.vatMode,
            calcEx.vatRate,
            calcEx.netAmount,
            calcEx.vatAmount,
            calcEx.grossAmount,
            calcEx.vatEligible,
            (ex.notes ?? '').trim(),
          ],
        );
      }

      return this.getById(id, client);
    });
  }

  async generateInvoice(id: number, userId: number, overrides?: { issueDate?: string }) {
    const tx = await this.getById(id);
    if (tx.status === 'cancelled') {
      throw new BadRequestException('รายการที่ยกเลิกแล้วไม่สามารถสร้างใบแจ้งหนี้ได้');
    }
    if (tx.linkedInvoice) {
      throw new ConflictException(
        `รายการนี้ถูกสร้างเป็นใบแจ้งหนี้ ${tx.linkedInvoice.number || tx.linkedInvoice.draft_ref} แล้ว`,
      );
    }

    if (tx.status === 'draft') {
      await this.dbService.query("UPDATE sales_transactions SET status = 'active', updated_at = NOW() WHERE id = $1", [id]);
    }

    const issueDate = (overrides?.issueDate || '').trim() || String(tx.transaction_date);
    const created = await this.invoicesService.createDraft(
      {
        customerId: Number(tx.customer_id),
        poNumber: String(tx.po_number || ''),
        issueDate,
        vatMode: (tx.vat_mode as VatMode) || 'exclusive',
        vatRate: Number(tx.vat_rate ?? 7),
        whtRate: Number(tx.wht_rate ?? 0),
        invoiceDiscount: Number(tx.invoice_discount ?? 0),
        notes: String(tx.notes ?? ''),
        items: (tx.items || []).map((it: Record<string, any>) => ({
          productId: it.product_id ? Number(it.product_id) : null,
          description: String(it.description),
          qty: Number(it.qty),
          unit: String(it.unit || 'ชิ้น'),
          unitPrice: Number(it.unit_price),
          discount: Number(it.discount || 0),
        })),
      },
      userId,
    );

    await this.dbService.query('UPDATE invoices SET transaction_id = $1 WHERE id = $2', [id, Number(created.id)]);
    return this.invoicesService.getById(Number(created.id));
  }

  async remove(id: number) {
    const existing = await this.getById(id);
    if (existing.linkedInvoice) {
      throw new ConflictException(
        `ไม่สามารถลบรายการได้ เนื่องจากเชื่อมกับใบแจ้งหนี้ ${existing.linkedInvoice.number || existing.linkedInvoice.draft_ref} กรุณาลบหรือยกเลิกใบแจ้งหนี้ก่อน`,
      );
    }
    await this.dbService.query('DELETE FROM sales_transactions WHERE id = $1', [id]);
    return { deleted: true, id, ref_code: existing.ref_code };
  }
}
