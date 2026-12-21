import type { InvoiceCopyMode } from '../documents/pdf-renderer.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import archiver from 'archiver';
import { PassThrough } from 'node:stream';
import { DatabaseService, SqlRunner } from '../database/database.service';
import { calculateInvoiceTotals, toSatang, VatMode } from '../common/billing-math';
import {
  CompanySnapshot,
  CustomerSnapshot,
  InvoiceRenderData,
  PdfRendererService,
} from '../documents/pdf-renderer.service';

export interface InvoiceItemDto {
  productId?: number | null;
  description: string;
  qty: number;
  unit?: string;
  unitPrice: number;
  discount?: number;
}

export interface InvoiceDto {
  customerId: number;
  number?: string;
  poNumber?: string;
  issueDate: string;
  dueDate?: string;
  creditTermDays?: number;
  billingPeriod?: string;
  vatMode?: VatMode;
  vatRate?: number;
  whtRate?: number;
  invoiceDiscount?: number;
  notes?: string;
  items: InvoiceItemDto[];
}

function addDaysIso(dateStr: string, days: number): string {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + Math.max(0, days));
  return d.toISOString().slice(0, 10);
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly pdfRenderer: PdfRendererService,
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

  private async getMaxExistingSeq(
    companyId: number,
    prefix: string,
    period: string,
    runner: SqlRunner,
  ): Promise<number> {
    const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const extractPattern = `^${escapedPrefix}${period}(\\d+)$`;
    const matchPattern = `^${escapedPrefix}${period}\\d+$`;
    const row = await this.dbService.queryOne<{ max_seq: number | null }>(
      `SELECT MAX(CAST(SUBSTRING(number FROM $2) AS INTEGER)) AS max_seq
       FROM invoices
       WHERE company_id = $1 AND number ~ $3`,
      [companyId, extractPattern, matchPattern],
      runner,
    );
    return Number(row?.max_seq || 0);
  }

  private async syncPeriodSeq(
    companyId: number,
    prefix: string,
    period: string,
    runner: SqlRunner,
  ): Promise<number> {
    const maxSeq = await this.getMaxExistingSeq(companyId, prefix, period, runner);
    await runner.query(
      `INSERT INTO document_sequences (company_id, document_type, period, last_number)
       VALUES ($1, 'invoice', $2, $3)
       ON CONFLICT (company_id, document_type, period)
       DO UPDATE SET last_number = EXCLUDED.last_number`,
      [companyId, period, maxSeq],
    );
    return maxSeq;
  }

  private async nextPeriodSeq(
    companyId: number,
    docType: 'invoice' | 'bill',
    issueDate: string,
    runner: SqlRunner,
    prefix = '',
  ): Promise<{ period: string; seq: number }> {
    const m = issueDate.match(/^(\d{4})-(\d{2})/);
    const period = m ? `${m[1]}${m[2]}` : new Date().toISOString().slice(0, 7).replace('-', '');
    await runner.query(
      `INSERT INTO document_sequences (company_id, document_type, period, last_number)
       VALUES ($1, $2, $3, 0)
       ON CONFLICT (company_id, document_type, period)
       DO UPDATE SET last_number = document_sequences.last_number`,
      [companyId, docType, period],
    );
    const maxSeq = await this.getMaxExistingSeq(companyId, prefix, period, runner);
    const nextSeq = maxSeq + 1;
    await runner.query(
      `UPDATE document_sequences SET last_number = $1
       WHERE company_id = $2 AND document_type = $3 AND period = $4`,
      [nextSeq, companyId, docType, period],
    );
    return { period, seq: nextSeq };
  }

  /** Ensure custom-typed invoice line items are registered in products so they can be reused later. */
  async ensureProductForItem(
    item: InvoiceItemDto,
    unitPrice: number,
    runner: SqlRunner,
  ): Promise<number | null> {
    if (item.productId && Number(item.productId) > 0) {
      return Number(item.productId);
    }
    const name = (item.description ?? '').trim();
    if (!name) return null;

    const existing = await this.dbService.queryOne<{ id: number }>(
      'SELECT id FROM products WHERE LOWER(TRIM(name)) = LOWER($1) LIMIT 1',
      [name],
      runner,
    );
    if (existing) {
      return Number(existing.id);
    }

    const maxRow = await this.dbService.queryOne<{ max_seq: number | null }>(
      `SELECT MAX(CAST(SUBSTRING(code FROM '^HW-(\\d+)$') AS INTEGER)) AS max_seq
       FROM products
       WHERE code ~ '^HW-\\d+$'`,
      [],
      runner,
    );
    let nextNum = Number(maxRow?.max_seq || 0) + 1;
    let code = '';
    while (true) {
      const candidate = `HW-${String(nextNum).padStart(3, '0')}`;
      const used = await this.dbService.queryOne<{ id: number }>(
        'SELECT id FROM products WHERE code = $1 LIMIT 1',
        [candidate],
        runner,
      );
      if (!used) {
        code = candidate;
        break;
      }
      nextNum++;
    }

    const unit = (item.unit ?? 'ชิ้น').trim() || 'ชิ้น';
    const price = Math.max(0, Number(unitPrice) || 0);
    const inserted = await this.dbService.queryOne<{ id: number }>(
      `INSERT INTO products (code, name, description, unit, default_price, tax_category, active)
       VALUES ($1, $2, '', $3, $4, 'vat', TRUE)
       RETURNING id`,
      [code, name, unit, price],
      runner,
    );
    return Number(inserted!.id);
  }

  async list(query: {
    q?: string;
    status?: string;
    paymentStatus?: string;
    customerId?: string;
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

    const today = new Date().toISOString().slice(0, 10);

    if (query.q && query.q.trim()) {
      const p = addParam(`%${query.q.trim()}%`);
      conditions.push(`(i.number ILIKE ${p} OR i.draft_ref ILIKE ${p} OR i.po_number ILIKE ${p} OR c.name ILIKE ${p})`);
    }
    if (query.status && query.status !== 'all') {
      conditions.push(`i.status = ${addParam(query.status)}`);
    }
    if (query.paymentStatus && query.paymentStatus !== 'all') {
      if (query.paymentStatus === 'overdue') {
        const pToday = addParam(today);
        conditions.push(`i.status = 'issued' AND i.payment_status != 'paid' AND i.due_date != '' AND i.due_date < ${pToday}`);
      } else {
        conditions.push(`i.payment_status = ${addParam(query.paymentStatus)}`);
      }
    }
    if (query.customerId) {
      conditions.push(`i.customer_id = ${addParam(Number(query.customerId))}`);
    }
    if (query.dateFrom) {
      conditions.push(`i.issue_date >= ${addParam(query.dateFrom)}`);
    }
    if (query.dateTo) {
      conditions.push(`i.issue_date <= ${addParam(query.dateTo)}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortMap: Record<string, string> = {
      number: 'COALESCE(i.number, i.draft_ref)',
      issue_date: 'i.issue_date',
      due_date: 'i.due_date',
      customer_name: 'c.name',
      net_total: 'i.net_total',
      status: 'i.status',
      payment_status: 'i.payment_status',
      id: 'i.id',
    };
    const sortCol = sortMap[query.sortBy || 'id'] || 'i.id';
    const sortDir = query.sortDir === 'asc' ? 'ASC' : 'DESC';

    const pageSizeRaw = Number(query.pageSize) || 10;
    const pageSize = [10, 25, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 10;
    const page = Math.max(1, Number(query.page) || 1);

    const totalRow = await this.dbService.queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM invoices i JOIN customers c ON c.id = i.customer_id ${where}`,
      args,
    );

    const total = Number(totalRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const pTodaySelect = `$${args.length + 1}`;
    const pLimit = `$${args.length + 2}`;
    const pOffset = `$${args.length + 3}`;

    const rows = await this.dbService.query(
      `SELECT i.*, c.name AS customer_name, c.tax_id AS customer_tax_id,
        CASE WHEN i.status = 'issued' AND i.payment_status != 'paid' AND i.due_date != '' AND i.due_date < ${pTodaySelect} THEN 1 ELSE 0 END AS is_overdue
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       ${where}
       ORDER BY ${sortCol} ${sortDir}, i.id DESC
       LIMIT ${pLimit} OFFSET ${pOffset}`,
      [...args, today, pageSize, offset],
    );

    return { items: rows, total, page: safePage, pageSize, totalPages };
  }

  async getById(id: number, runner?: SqlRunner): Promise<Record<string, any>> {
    const today = new Date().toISOString().slice(0, 10);
    const invoice = await this.dbService.queryOne(
      `SELECT i.*, c.name AS customer_name, c.address AS customer_address, c.tax_id AS customer_tax_id,
        c.branch_type AS customer_branch_type, c.branch_code AS customer_branch_code,
        CASE WHEN i.status = 'issued' AND i.payment_status != 'paid' AND i.due_date != '' AND i.due_date < $1 THEN 1 ELSE 0 END AS is_overdue
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       WHERE i.id = $2`,
      [today, id],
      runner,
    );

    if (!invoice) throw new NotFoundException('ไม่พบใบแจ้งหนี้');

    const items = await this.dbService.query(
      'SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY line_no ASC',
      [id],
      runner,
    );

    const linkedBills = await this.dbService.query(
      `SELECT DISTINCT b.id, b.number, b.draft_ref, b.issue_date, b.status, b.grand_total
       FROM bills b
       JOIN bill_items bi ON bi.bill_id = b.id
       WHERE bi.invoice_id = $1
       ORDER BY b.id DESC`,
      [id],
      runner,
    );

    return {
      ...invoice,
      customer_snapshot_parsed: JSON.parse(String(invoice.customer_snapshot || '{}')),
      company_snapshot_parsed: JSON.parse(String(invoice.company_snapshot || '{}')),
      items,
      linkedBills,
    };
  }

  async createDraft(dto: InvoiceDto, userId: number) {
    if (!dto.customerId) throw new BadRequestException('กรุณาเลือกลูกค้า');
    if (!dto.items || dto.items.length === 0) throw new BadRequestException('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');

    const company = await this.getCompany();
    const customer = await this.getCustomer(dto.customerId);
    const issueDate = dto.issueDate || new Date().toISOString().slice(0, 10);
    const creditTermDays =
      dto.creditTermDays !== undefined ? Math.max(0, Number(dto.creditTermDays) || 0) : Number(customer.credit_term_days || 30);
    const dueDate = dto.dueDate || addDaysIso(issueDate, creditTermDays);
    const billingPeriod = dto.billingPeriod || issueDate.slice(0, 7);

    const totals = calculateInvoiceTotals({
      items: dto.items.map((it) => ({ qty: it.qty, unitPrice: it.unitPrice, discount: it.discount })),
      invoiceDiscount: dto.invoiceDiscount,
      vatMode: dto.vatMode ?? 'exclusive',
      vatRate: dto.vatRate !== undefined ? Number(dto.vatRate) : Number(company.default_vat_rate ?? 7),
      whtRate: dto.whtRate ?? 0,
    });

    const notes = (dto.notes ?? '').trim() || String(company.default_notes ?? '');
    const customNumber = (dto.number ?? '').trim() || null;
    const draftRef = `DRAFT-IV-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;

    return this.dbService.runInTransaction(async (client) => {
      if (customNumber) {
        const dup = await this.dbService.queryOne<{ id: number }>(
          'SELECT id FROM invoices WHERE company_id = $1 AND number = $2',
          [Number(company.id), customNumber],
          client,
        );
        if (dup) {
          throw new ConflictException(`เลขที่เอกสาร ${customNumber} ถูกใช้งานแล้ว`);
        }
      }

      const inserted = await this.dbService.queryOne<{ id: number }>(
        `INSERT INTO invoices (
          company_id, customer_id, number, draft_ref, po_number, issue_date, due_date, credit_term_days,
          billing_period, status, payment_status, vat_mode, vat_rate, wht_rate, invoice_discount,
          subtotal, taxable_base, vat_amount, grand_total, wht_amount, net_total, paid_amount,
          amount_in_words_th, notes, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft', 'unpaid', $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 0, $20, $21, $22)
        RETURNING id`,
        [
          Number(company.id),
          Number(customer.id),
          customNumber,
          draftRef,
          (dto.poNumber ?? '').trim(),
          issueDate,
          dueDate,
          creditTermDays,
          billingPeriod,
          dto.vatMode ?? 'exclusive',
          totals.vatRate,
          totals.whtRate,
          totals.invoiceDiscount,
          totals.subtotal,
          totals.taxableBase,
          totals.vatAmount,
          totals.grandTotal,
          totals.whtAmount,
          totals.netTotal,
          totals.amountInWordsTh,
          notes,
          userId,
        ],
        client,
      );

      const invoiceId = Number(inserted!.id);
      for (let idx = 0; idx < dto.items.length; idx++) {
        const item = dto.items[idx];
        const calc = totals.lines[idx];
        const productId = await this.ensureProductForItem(item, calc.unitPrice, client);
        await client.query(
          `INSERT INTO invoice_items (invoice_id, line_no, product_id, description, qty, unit, unit_price, discount, amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            invoiceId,
            idx + 1,
            productId,
            item.description.trim(),
            calc.qty,
            (item.unit ?? 'ชิ้น').trim() || 'ชิ้น',
            calc.unitPrice,
            calc.discount,
            calc.amount,
          ],
        );
      }

      return this.getById(invoiceId, client);
    });
  }

  async updateDraft(id: number, dto: InvoiceDto) {
    const existing = await this.getById(id);
    if (existing.status === 'cancelled') {
      throw new BadRequestException('เอกสารที่ยกเลิกแล้วไม่สามารถแก้ไขได้');
    }
    if (!dto.customerId) throw new BadRequestException('กรุณาเลือกลูกค้า');
    if (!dto.items || dto.items.length === 0) throw new BadRequestException('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');

    const isIssued = existing.status === 'issued';
    const company = await this.getCompany();
    const customer = await this.getCustomer(dto.customerId);
    const issueDate = dto.issueDate || String(existing.issue_date);
    const creditTermDays =
      dto.creditTermDays !== undefined ? Math.max(0, Number(dto.creditTermDays) || 0) : Number(existing.credit_term_days);
    const dueDate = dto.dueDate || addDaysIso(issueDate, creditTermDays);
    const billingPeriod = dto.billingPeriod || issueDate.slice(0, 7);

    const totals = calculateInvoiceTotals({
      items: dto.items.map((it) => ({ qty: it.qty, unitPrice: it.unitPrice, discount: it.discount })),
      invoiceDiscount: dto.invoiceDiscount,
      vatMode: dto.vatMode ?? 'exclusive',
      vatRate: dto.vatRate !== undefined ? Number(dto.vatRate) : Number(company.default_vat_rate ?? 7),
      whtRate: dto.whtRate ?? 0,
    });

    const customNumber = isIssued
      ? (dto.number ?? '').trim() || String(existing.number || '')
      : dto.number !== undefined
        ? dto.number.trim() || null
        : existing.number
          ? String(existing.number)
          : null;

    const updated = await this.dbService.runInTransaction(async (client) => {
      if (customNumber) {
        const dup = await this.dbService.queryOne<{ id: number }>(
          'SELECT id FROM invoices WHERE company_id = $1 AND number = $2 AND id != $3',
          [Number(company.id), customNumber, id],
          client,
        );
        if (dup) {
          throw new ConflictException(`เลขที่เอกสาร ${customNumber} ถูกใช้งานแล้ว`);
        }
        if (isIssued) {
          const prefix = String(company.invoice_prefix || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const seqMatch = customNumber.match(new RegExp(`^${prefix}(\\d{6})(\\d+)$`));
          if (seqMatch) {
            await client.query(
              `INSERT INTO document_sequences (company_id, document_type, period, last_number)
               VALUES ($1, 'invoice', $2, $3)
               ON CONFLICT (company_id, document_type, period)
               DO UPDATE SET last_number = GREATEST(document_sequences.last_number, EXCLUDED.last_number)`,
              [Number(company.id), seqMatch[1], Number(seqMatch[2])],
            );
          }
        }
      }

      if (isIssued) {
        const companySnapshot: CompanySnapshot = {
          name_th: String(company.name_th),
          name_en: String(company.name_en),
          address: String(company.address),
          tax_id: String(company.tax_id),
          branch: String(company.branch),
          tel: String(company.tel),
          email: String(company.email),
          logo_data_url: String(company.logo_data_url || ''),
          signature_data_url: String(company.signature_data_url || ''),
        };
        const customerSnapshot: CustomerSnapshot = {
          name: String(customer.name),
          address: String(customer.address),
          tax_id: String(customer.tax_id),
          branch_type: (customer.branch_type as 'head_office' | 'branch') || 'head_office',
          branch_code: String(customer.branch_code || ''),
        };
        const paidAmount = Math.min(totals.grandTotal, Number(existing.paid_amount || 0));
        const paidSatang = toSatang(paidAmount);
        const targetSatang = toSatang(totals.grandTotal);
        const paymentStatus =
          paidSatang <= 0 ? 'unpaid' : paidSatang >= targetSatang - 1 ? 'paid' : 'partially_paid';

        await client.query(
          `UPDATE invoices SET
            customer_id = $1, number = $2, po_number = $3, issue_date = $4, due_date = $5, credit_term_days = $6,
            billing_period = $7, vat_mode = $8, vat_rate = $9, wht_rate = $10, invoice_discount = $11,
            subtotal = $12, taxable_base = $13, vat_amount = $14, grand_total = $15, wht_amount = $16,
            net_total = $17, amount_in_words_th = $18, notes = $19,
            customer_snapshot = $20, company_snapshot = $21, paid_amount = $22, payment_status = $23,
            pdf_path = '', updated_at = NOW()
           WHERE id = $24`,
          [
            Number(customer.id),
            customNumber,
            (dto.poNumber ?? '').trim(),
            issueDate,
            dueDate,
            creditTermDays,
            billingPeriod,
            dto.vatMode ?? 'exclusive',
            totals.vatRate,
            totals.whtRate,
            totals.invoiceDiscount,
            totals.subtotal,
            totals.taxableBase,
            totals.vatAmount,
            totals.grandTotal,
            totals.whtAmount,
            totals.netTotal,
            totals.amountInWordsTh,
            dto.notes ?? '',
            JSON.stringify(customerSnapshot),
            JSON.stringify(companySnapshot),
            paidAmount,
            paymentStatus,
            id,
          ],
        );
        await client.query('DELETE FROM idempotency_keys WHERE endpoint = $1', [`issue-invoice-${id}`]);
      } else {
        await client.query(
          `UPDATE invoices SET
            customer_id = $1, number = $2, po_number = $3, issue_date = $4, due_date = $5, credit_term_days = $6,
            billing_period = $7, vat_mode = $8, vat_rate = $9, wht_rate = $10, invoice_discount = $11,
            subtotal = $12, taxable_base = $13, vat_amount = $14, grand_total = $15, wht_amount = $16,
            net_total = $17, amount_in_words_th = $18, notes = $19, updated_at = NOW()
           WHERE id = $20`,
          [
            Number(customer.id),
            customNumber,
            (dto.poNumber ?? '').trim(),
            issueDate,
            dueDate,
            creditTermDays,
            billingPeriod,
            dto.vatMode ?? 'exclusive',
            totals.vatRate,
            totals.whtRate,
            totals.invoiceDiscount,
            totals.subtotal,
            totals.taxableBase,
            totals.vatAmount,
            totals.grandTotal,
            totals.whtAmount,
            totals.netTotal,
            totals.amountInWordsTh,
            dto.notes ?? '',
            id,
          ],
        );
      }

      await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [id]);
      for (let idx = 0; idx < dto.items.length; idx++) {
        const item = dto.items[idx];
        const calc = totals.lines[idx];
        const productId = await this.ensureProductForItem(item, calc.unitPrice, client);
        await client.query(
          `INSERT INTO invoice_items (invoice_id, line_no, product_id, description, qty, unit, unit_price, discount, amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            id,
            idx + 1,
            productId,
            item.description.trim(),
            calc.qty,
            (item.unit ?? 'ชิ้น').trim() || 'ชิ้น',
            calc.unitPrice,
            calc.discount,
            calc.amount,
          ],
        );
      }

      return this.getById(id, client);
    });

    if (isIssued && existing.number) {
      const prefixStr = String(company.invoice_prefix || '');
      const escapedPrefix = prefixStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const oldMatch = String(existing.number).match(new RegExp(`^${escapedPrefix}(\\d{6})\\d+$`));
      if (oldMatch) {
        await this.syncPeriodSeq(Number(company.id), prefixStr, oldMatch[1], this.dbService.db);
      }
    }

    if (isIssued && existing.pdf_path) {
      this.pdfRenderer.deleteStoredPdf(String(existing.pdf_path));
    }

    return updated;
  }

  async issue(id: number, userId: number, idempotencyKey?: string) {
    if (idempotencyKey) {
      const cached = await this.dbService.queryOne<{ response_json: string }>(
        'SELECT response_json FROM idempotency_keys WHERE key = $1 AND endpoint = $2',
        [idempotencyKey, `issue-invoice-${id}`],
      );
      if (cached) return JSON.parse(cached.response_json);
    }

    const issued = await this.dbService.runInTransaction(async (client) => {
      const existing = await this.getById(id, client);
      if (existing.status === 'issued') {
        return existing;
      }
      if (existing.status !== 'draft') {
        throw new BadRequestException('ไม่สามารถออกเอกสารที่ถูกยกเลิกแล้วได้');
      }

      const company = await this.getCompany(client);
      const customer = await this.getCustomer(Number(existing.customer_id), client);
      const existingNum = String(existing.number || '').trim();
      let docNumber = '';
      if (existingNum) {
        const dup = await this.dbService.queryOne<{ id: number }>(
          'SELECT id FROM invoices WHERE company_id = $1 AND number = $2 AND id != $3',
          [Number(company.id), existingNum, id],
          client,
        );
        if (dup) {
          throw new ConflictException(`เลขที่เอกสาร ${existingNum} ถูกใช้งานแล้ว`);
        }
        docNumber = existingNum;
        const prefix = String(company.invoice_prefix || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const seqMatch = existingNum.match(new RegExp(`^${prefix}(\\d{6})(\\d+)$`));
        if (seqMatch) {
          await client.query(
            `INSERT INTO document_sequences (company_id, document_type, period, last_number)
             VALUES ($1, 'invoice', $2, $3)
             ON CONFLICT (company_id, document_type, period)
             DO UPDATE SET last_number = GREATEST(document_sequences.last_number, EXCLUDED.last_number)`,
            [Number(company.id), seqMatch[1], Number(seqMatch[2])],
          );
        }
      } else {
        while (true) {
          const { period, seq } = await this.nextPeriodSeq(
            Number(company.id),
            'invoice',
            String(existing.issue_date),
            client,
            String(company.invoice_prefix || ''),
          );
          const candidate = `${company.invoice_prefix}${period}${String(seq).padStart(4, '0')}`;
          const used = await this.dbService.queryOne<{ id: number }>(
            'SELECT id FROM invoices WHERE company_id = $1 AND number = $2',
            [Number(company.id), candidate],
            client,
          );
          if (!used) {
            docNumber = candidate;
            break;
          }
        }
      }

      const companySnapshot: CompanySnapshot = {
        name_th: String(company.name_th),
        name_en: String(company.name_en),
        address: String(company.address),
        tax_id: String(company.tax_id),
        branch: String(company.branch),
        tel: String(company.tel),
        email: String(company.email),
        logo_data_url: String(company.logo_data_url || ''),
        signature_data_url: String(company.signature_data_url || ''),
      };
      const customerSnapshot: CustomerSnapshot = {
        name: String(customer.name),
        address: String(customer.address),
        tax_id: String(customer.tax_id),
        branch_type: (customer.branch_type as 'head_office' | 'branch') || 'head_office',
        branch_code: String(customer.branch_code || ''),
      };

      await client.query(
        `UPDATE invoices SET
          number = $1, status = 'issued', customer_snapshot = $2, company_snapshot = $3,
          issued_by = $4, issued_at = NOW(), updated_at = NOW()
         WHERE id = $5`,
        [docNumber, JSON.stringify(customerSnapshot), JSON.stringify(companySnapshot), userId, id],
      );

      return this.getById(id, client);
    });

    try {
      const pdfBuf = await this.generatePdfBuffer(id, 'all');
      const relPath = `invoices/${issued.number}.pdf`;
      this.pdfRenderer.saveImmutablePdf(relPath, pdfBuf);
      await this.dbService.query('UPDATE invoices SET pdf_path = $1 WHERE id = $2', [relPath, id]);
    } catch {
      // Fallback: PDF renders on demand
    }

    const result = await this.getById(id);
    if (idempotencyKey) {
      await this.dbService.query(
        `INSERT INTO idempotency_keys (key, endpoint, response_json)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET response_json = EXCLUDED.response_json`,
        [idempotencyKey, `issue-invoice-${id}`, JSON.stringify(result)],
      );
    }
    return result;
  }

  async cancel(id: number, reason: string) {
    const existing = await this.getById(id);
    if (existing.status === 'cancelled') {
      throw new BadRequestException('เอกสารถูกยกเลิกไปแล้ว');
    }
    const activeBill = await this.dbService.queryOne<{ id: number; number: string }>(
      `SELECT b.id, b.number FROM bills b
       JOIN bill_items bi ON bi.bill_id = b.id
       WHERE bi.invoice_id = $1 AND b.status = 'issued' LIMIT 1`,
      [id],
    );
    if (activeBill) {
      throw new ConflictException(`ไม่สามารถยกเลิกได้ เนื่องจากอ้างอิงอยู่ในใบเสร็จ ${activeBill.number}`);
    }

    await this.dbService.query(
      "UPDATE invoices SET status = 'cancelled', cancel_reason = $1, cancelled_at = NOW(), updated_at = NOW() WHERE id = $2",
      [(reason ?? '').trim() || 'ยกเลิกเอกสาร', id],
    );

    return this.getById(id);
  }

  async remove(id: number) {
    const removed = await this.dbService.runInTransaction(async (client) => {
      const existing = await this.getById(id, client);
      const activeBill = await this.dbService.queryOne<{ id: number; number: string; draft_ref: string }>(
        `SELECT b.id, b.number, b.draft_ref
         FROM bill_items bi
         JOIN bills b ON b.id = bi.bill_id
         WHERE bi.invoice_id = $1 AND b.status != 'cancelled'
         LIMIT 1`,
        [id],
        client,
      );
      if (activeBill) {
        throw new BadRequestException(
          'ไม่สามารถลบใบแจ้งหนี้นี้ได้ เนื่องจากมีใบเสร็จที่อ้างอิงอยู่ กรุณาลบใบเสร็จก่อน',
        );
      }

      await client.query('UPDATE bill_items SET invoice_id = NULL WHERE invoice_id = $1', [id]);
      await client.query('DELETE FROM idempotency_keys WHERE endpoint = $1', [`issue-invoice-${id}`]);
      await client.query('DELETE FROM invoices WHERE id = $1', [id]);

      if (existing.number) {
        const company = await this.getCompany(client);
        const prefixStr = String(company.invoice_prefix || '');
        const escapedPrefix = prefixStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const seqMatch = String(existing.number).match(new RegExp(`^${escapedPrefix}(\\d{6})\\d+$`));
        if (seqMatch) {
          await this.syncPeriodSeq(Number(company.id), prefixStr, seqMatch[1], client);
        }
      }

      return {
        deleted: true,
        id,
        number: String(existing.number || existing.draft_ref),
        pdf_path: String(existing.pdf_path || ''),
      };
    });

    this.pdfRenderer.deleteStoredPdf(removed.pdf_path);
    return { deleted: true, id: removed.id, number: removed.number };
  }

  async duplicate(id: number, userId: number, overrides?: { issueDate?: string; billingPeriod?: string }) {
    const src = await this.getById(id);
    const issueDate = overrides?.issueDate || new Date().toISOString().slice(0, 10);
    const billingPeriod = overrides?.billingPeriod || issueDate.slice(0, 7);

    return this.createDraft(
      {
        customerId: Number(src.customer_id),
        poNumber: '',
        issueDate,
        creditTermDays: Number(src.credit_term_days || 30),
        billingPeriod,
        vatMode: (src.vat_mode as VatMode) || 'exclusive',
        vatRate: Number(src.vat_rate ?? 7),
        whtRate: Number(src.wht_rate ?? 0),
        invoiceDiscount: Number(src.invoice_discount ?? 0),
        notes: String(src.notes ?? ''),
        items: (src.items || []).map((it: Record<string, any>) => ({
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
  }

  async bulkGenerateDrafts(
    input: { sourceInvoiceIds: number[]; issueDate: string; billingPeriod: string },
    userId: number,
  ) {
    if (!input.sourceInvoiceIds?.length) {
      throw new BadRequestException('กรุณาเลือกใบแจ้งหนี้ต้นทางอย่างน้อย 1 รายการ');
    }
    const billingPeriod = input.billingPeriod || input.issueDate.slice(0, 7);
    const created: unknown[] = [];
    const skipped: Array<{ sourceId: number; reason: string }> = [];

    for (const srcId of input.sourceInvoiceIds) {
      const src = await this.getById(srcId);
      const dupCheck = await this.dbService.queryOne<{ id: number; ref: string }>(
        `SELECT id, COALESCE(number, draft_ref) AS ref FROM invoices
         WHERE customer_id = $1 AND billing_period = $2 AND status != 'cancelled' LIMIT 1`,
        [Number(src.customer_id), billingPeriod],
      );

      if (dupCheck) {
        skipped.push({
          sourceId: srcId,
          reason: `มีเอกสารของลูกค้ารายนี้ในรอบบิล ${billingPeriod} แล้ว (${dupCheck.ref})`,
        });
        continue;
      }
      created.push(await this.duplicate(srcId, userId, { issueDate: input.issueDate, billingPeriod }));
    }

    return { createdCount: created.length, skippedCount: skipped.length, created, skipped };
  }

  async buildRenderData(id: number): Promise<InvoiceRenderData> {
    const inv = await this.getById(id);
    const company = await this.getCompany();
    const useSnapshot = inv.status === 'issued' || inv.status === 'cancelled';

    const companySnap: CompanySnapshot =
      useSnapshot && inv.company_snapshot_parsed?.name_th
        ? (inv.company_snapshot_parsed as CompanySnapshot)
        : {
            name_th: String(company.name_th),
            name_en: String(company.name_en),
            address: String(company.address),
            tax_id: String(company.tax_id),
            branch: String(company.branch),
            tel: String(company.tel),
            email: String(company.email),
            logo_data_url: String(company.logo_data_url || ''),
            signature_data_url: String(company.signature_data_url || ''),
          };

    const customerSnap: CustomerSnapshot =
      useSnapshot && inv.customer_snapshot_parsed?.name
        ? (inv.customer_snapshot_parsed as CustomerSnapshot)
        : {
            name: String(inv.customer_name),
            address: String(inv.customer_address || ''),
            tax_id: String(inv.customer_tax_id || ''),
            branch_type: (inv.customer_branch_type as 'head_office' | 'branch') || 'head_office',
            branch_code: String(inv.customer_branch_code || ''),
          };

    return {
      number: String(inv.number || inv.draft_ref),
      issue_date: String(inv.issue_date),
      po_number: String(inv.po_number || ''),
      subtotal: Number(inv.subtotal || 0),
      vat_rate: Number(inv.vat_rate || 0),
      vat_amount: Number(inv.vat_amount || 0),
      grand_total: Number(inv.grand_total || 0),
      wht_rate: Number(inv.wht_rate || 0),
      wht_amount: Number(inv.wht_amount || 0),
      net_total: Number(inv.net_total || 0),
      amount_in_words_th: String(inv.amount_in_words_th || ''),
      notes: String(inv.notes || '').trim() || String(company.default_notes || ''),
      company: companySnap,
      customer: customerSnap,
      items: (inv.items || []).map((it: Record<string, any>) => ({
        line_no: Number(it.line_no),
        description: String(it.description),
        qty: Number(it.qty),
        unit: String(it.unit || ''),
        unit_price: Number(it.unit_price),
        discount: Number(it.discount || 0),
        amount: Number(it.amount),
      })),
    };
  }

  async getPrintableHtml(id: number, copyMode: InvoiceCopyMode = 'all'): Promise<string> {
    return this.pdfRenderer.buildInvoiceHtml(await this.buildRenderData(id), copyMode);
  }

  async generatePdfBuffer(id: number, copyMode: InvoiceCopyMode = 'all'): Promise<Buffer> {
    const html = await this.getPrintableHtml(id, copyMode);
    return this.pdfRenderer.renderHtmlToPdfBuffer(html);
  }

  async bulkExportZip(ids: number[]): Promise<Buffer> {
    if (!ids?.length) throw new BadRequestException('กรุณาเลือกเอกสารอย่างน้อย 1 รายการ');
    const archive = archiver('zip', { zlib: { level: 9 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve, reject) => {
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      archive.on('error', reject);
    });
    archive.pipe(stream);

    for (const id of ids) {
      const inv = await this.getById(id);
      const buf = await this.generatePdfBuffer(id, 'all');
      const fname = `${inv.number || inv.draft_ref}.pdf`;
      archive.append(buf, { name: fname });
    }
    await archive.finalize();
    return done;
  }

  async exportExcel(query: Record<string, string>): Promise<Buffer> {
    const res = await this.list({ ...query, page: '1', pageSize: '100' });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Invoices');
    sheet.addRow([
      'เลขที่เอกสาร',
      'วันที่',
      'ครบกำหนด',
      'ลูกค้า',
      'PO Number',
      'ยอดก่อนภาษี',
      'VAT',
      'ยอดสุทธิ',
      'ชำระแล้ว',
      'สถานะเอกสาร',
      'สถานะชำระ',
    ]);
    for (const row of res.items as Array<Record<string, unknown>>) {
      sheet.addRow([
        row.number || row.draft_ref,
        row.issue_date,
        row.due_date,
        row.customer_name,
        row.po_number,
        row.subtotal,
        row.vat_amount,
        row.net_total,
        row.paid_amount,
        row.status,
        row.payment_status,
      ]);
    }
    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
  }
}
