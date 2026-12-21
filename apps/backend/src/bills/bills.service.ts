import type { BillCopyMode } from '../documents/pdf-renderer.service';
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
import { calculateBillTotals, fromSatang, round2, toSatang, VatMode } from '../common/billing-math';
import {
  BillRenderData,
  CompanySnapshot,
  CustomerSnapshot,
  PdfRendererService,
} from '../documents/pdf-renderer.service';

export interface BillItemDto {
  invoiceId?: number | null;
  invoiceNumber?: string;
  invoiceDate?: string;
  description: string;
  amount: number;
}

export interface BillDto {
  customerId: number;
  number?: string;
  issueDate: string;
  paymentDate?: string;
  taxPointDate?: string;
  vatMode?: VatMode;
  vatRate?: number;
  whtAmount?: number;
  paymentMethod: 'cash' | 'transfer' | 'cheque';
  cashAmount?: number;
  transferAmount?: number;
  chequeBank?: string;
  chequeNumber?: string;
  chequeDate?: string;
  chequeAmount?: number;
  paymentReference?: string;
  notes?: string;
  items: BillItemDto[];
}

@Injectable()
export class BillsService {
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
       FROM bills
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
       VALUES ($1, 'bill', $2, $3)
       ON CONFLICT (company_id, document_type, period)
       DO UPDATE SET last_number = EXCLUDED.last_number`,
      [companyId, period, maxSeq],
    );
    return maxSeq;
  }

  private async nextPeriodSeq(
    companyId: number,
    issueDate: string,
    runner: SqlRunner,
    prefix = '',
  ): Promise<{ period: string; seq: number }> {
    const m = issueDate.match(/^(\d{4})-(\d{2})/);
    const period = m ? `${m[1]}${m[2]}` : new Date().toISOString().slice(0, 7).replace('-', '');
    await runner.query(
      `INSERT INTO document_sequences (company_id, document_type, period, last_number)
       VALUES ($1, 'bill', $2, 0)
       ON CONFLICT (company_id, document_type, period)
       DO UPDATE SET last_number = document_sequences.last_number`,
      [companyId, period],
    );
    const maxSeq = await this.getMaxExistingSeq(companyId, prefix, period, runner);
    const nextSeq = maxSeq + 1;
    await runner.query(
      `UPDATE document_sequences SET last_number = $1
       WHERE company_id = $2 AND document_type = 'bill' AND period = $3`,
      [nextSeq, companyId, period],
    );
    return { period, seq: nextSeq };
  }

  async list(query: {
    q?: string;
    status?: string;
    paymentMethod?: string;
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

    if (query.q && query.q.trim()) {
      const p = addParam(`%${query.q.trim()}%`);
      conditions.push(`(b.number ILIKE ${p} OR b.draft_ref ILIKE ${p} OR b.payment_reference ILIKE ${p} OR c.name ILIKE ${p})`);
    }
    if (query.status && query.status !== 'all') {
      conditions.push(`b.status = ${addParam(query.status)}`);
    }
    if (query.paymentMethod && query.paymentMethod !== 'all') {
      conditions.push(`b.payment_method = ${addParam(query.paymentMethod)}`);
    }
    if (query.customerId) {
      conditions.push(`b.customer_id = ${addParam(Number(query.customerId))}`);
    }
    if (query.dateFrom) {
      conditions.push(`b.issue_date >= ${addParam(query.dateFrom)}`);
    }
    if (query.dateTo) {
      conditions.push(`b.issue_date <= ${addParam(query.dateTo)}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortMap: Record<string, string> = {
      number: 'COALESCE(b.number, b.draft_ref)',
      issue_date: 'b.issue_date',
      payment_date: 'b.payment_date',
      customer_name: 'c.name',
      grand_total: 'b.grand_total',
      status: 'b.status',
      id: 'b.id',
    };
    const sortCol = sortMap[query.sortBy || 'id'] || 'b.id';
    const sortDir = query.sortDir === 'asc' ? 'ASC' : 'DESC';

    const pageSizeRaw = Number(query.pageSize) || 10;
    const pageSize = [10, 25, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 10;
    const page = Math.max(1, Number(query.page) || 1);

    const totalRow = await this.dbService.queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM bills b JOIN customers c ON c.id = b.customer_id ${where}`,
      args,
    );

    const total = Number(totalRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const pLimit = `$${args.length + 1}`;
    const pOffset = `$${args.length + 2}`;

    const rows = await this.dbService.query(
      `SELECT b.*, c.name AS customer_name, c.tax_id AS customer_tax_id
       FROM bills b
       JOIN customers c ON c.id = b.customer_id
       ${where}
       ORDER BY ${sortCol} ${sortDir}, b.id DESC
       LIMIT ${pLimit} OFFSET ${pOffset}`,
      [...args, pageSize, offset],
    );

    return { items: rows, total, page: safePage, pageSize, totalPages };
  }

  async getById(id: number, runner?: SqlRunner): Promise<Record<string, any>> {
    const bill = await this.dbService.queryOne(
      `SELECT b.*, c.name AS customer_name, c.address AS customer_address, c.tax_id AS customer_tax_id,
        c.branch_type AS customer_branch_type, c.branch_code AS customer_branch_code
       FROM bills b
       JOIN customers c ON c.id = b.customer_id
       WHERE b.id = $1`,
      [id],
      runner,
    );

    if (!bill) throw new NotFoundException('ไม่พบใบเสร็จรับเงิน / ใบกำกับภาษี');

    const items = await this.dbService.query(
      'SELECT * FROM bill_items WHERE bill_id = $1 ORDER BY line_no ASC',
      [id],
      runner,
    );

    return {
      ...bill,
      customer_snapshot_parsed: JSON.parse(String(bill.customer_snapshot || '{}')),
      company_snapshot_parsed: JSON.parse(String(bill.company_snapshot || '{}')),
      items,
    };
  }

  async createDraftFromInvoices(
    input: {
      invoiceIds: number[];
      issueDate?: string;
      paymentDate?: string;
      paymentMethod?: 'cash' | 'transfer' | 'cheque';
    },
    userId: number,
  ) {
    if (!input.invoiceIds?.length) throw new BadRequestException('กรุณาเลือกใบแจ้งหนี้อย่างน้อย 1 ใบ');

    const invoices: Array<{ invoice: Record<string, any>; items: Array<Record<string, any>> }> = [];
    for (const invId of input.invoiceIds) {
      const row = await this.dbService.queryOne('SELECT * FROM invoices WHERE id = $1', [invId]);
      if (!row) throw new NotFoundException(`ไม่พบใบแจ้งหนี้ #${invId}`);
      if (row.status !== 'issued') {
        throw new BadRequestException(`ใบแจ้งหนี้ ${row.draft_ref} ยังไม่ได้ออกเอกสารจริง`);
      }
      if (row.payment_status === 'paid') {
        throw new BadRequestException(`ใบแจ้งหนี้ ${row.number} ชำระครบแล้ว`);
      }
      const items = await this.dbService.query(
        'SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY line_no ASC',
        [invId],
      );
      invoices.push({ invoice: row, items });
    }

    const firstCustomerId = Number(invoices[0].invoice.customer_id);
    if (invoices.some((entry) => Number(entry.invoice.customer_id) !== firstCustomerId)) {
      throw new BadRequestException('ใบแจ้งหนี้ที่รวมออกบิลเดียวกันต้องเป็นของลูกค้ารายเดียวกัน');
    }

    const billItems: BillItemDto[] = [];
    let totalWht = 0;
    for (const { invoice, items } of invoices) {
      totalWht = round2(totalWht + Number(invoice.wht_amount || 0));
      for (const it of items) {
        billItems.push({
          invoiceId: Number(invoice.id),
          invoiceNumber: String(invoice.number),
          invoiceDate: String(invoice.issue_date),
          description: String(it.description),
          amount: Number(it.amount),
        });
      }
    }

    const today = new Date().toISOString().slice(0, 10);
    const firstInv = invoices[0].invoice;
    return this.createDraft(
      {
        customerId: firstCustomerId,
        issueDate: input.issueDate || today,
        paymentDate: input.paymentDate || today,
        taxPointDate: input.paymentDate || today,
        vatMode: (firstInv.vat_mode as VatMode) || 'exclusive',
        vatRate: Number(firstInv.vat_rate ?? 7),
        whtAmount: totalWht,
        paymentMethod: input.paymentMethod || 'transfer',
        items: billItems,
      },
      userId,
    );
  }

  async transferFromInvoices(
    input: {
      invoiceIds: number[];
      issueDate?: string;
      paymentMethod?: 'cash' | 'transfer' | 'cheque';
    },
    userId: number,
  ) {
    const uniqueIds = [...new Set((input.invoiceIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))];
    if (uniqueIds.length === 0) {
      throw new BadRequestException('กรุณาเลือกใบแจ้งหนี้อย่างน้อย 1 ใบ');
    }

    const issueDate = (input.issueDate || '').trim() || new Date().toISOString().slice(0, 10);
    const paymentMethod = input.paymentMethod || 'transfer';
    const created: Array<Record<string, any>> = [];

    for (const invId of uniqueIds) {
      const draft = await this.createDraftFromInvoices(
        {
          invoiceIds: [invId],
          issueDate,
          paymentDate: issueDate,
          paymentMethod,
        },
        userId,
      );
      const issued = await this.issue(Number(draft.id), userId);
      created.push(issued);
    }

    return { created, count: created.length };
  }

  async createDraft(dto: BillDto, userId: number) {
    if (!dto.customerId) throw new BadRequestException('กรุณาเลือกลูกค้า');
    if (!dto.items || dto.items.length === 0) throw new BadRequestException('กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');

    const company = await this.getCompany();
    const customer = await this.getCustomer(dto.customerId);
    const issueDate = dto.issueDate || new Date().toISOString().slice(0, 10);
    const paymentDate = dto.paymentDate || issueDate;
    const taxPointDate = dto.taxPointDate || paymentDate;

    const totals = calculateBillTotals({
      items: dto.items.map((it) => ({ amount: it.amount })),
      vatMode: dto.vatMode ?? 'exclusive',
      vatRate: dto.vatRate !== undefined ? Number(dto.vatRate) : Number(company.default_vat_rate ?? 7),
      whtAmount: dto.whtAmount ?? 0,
    });

    const method = ['cash', 'transfer', 'cheque'].includes(dto.paymentMethod) ? dto.paymentMethod : 'transfer';
    const cashAmount = method === 'cash' ? round2(dto.cashAmount ?? totals.netReceivedAmount) : 0;
    const transferAmount = method === 'transfer' ? round2(dto.transferAmount ?? totals.netReceivedAmount) : 0;
    const chequeAmount = method === 'cheque' ? round2(dto.chequeAmount ?? totals.netReceivedAmount) : 0;

    const draftRef = `DRAFT-RE-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const customNumber = (dto.number ?? '').trim() || null;

    return this.dbService.runInTransaction(async (client) => {
      if (customNumber) {
        const dup = await this.dbService.queryOne<{ id: number }>(
          'SELECT id FROM bills WHERE company_id = $1 AND number = $2',
          [Number(company.id), customNumber],
          client,
        );
        if (dup) {
          throw new ConflictException(`เลขที่เอกสาร ${customNumber} ถูกใช้งานแล้ว`);
        }
      }

      const inserted = await this.dbService.queryOne<{ id: number }>(
        `INSERT INTO bills (
          company_id, customer_id, number, draft_ref, issue_date, payment_date, tax_point_date,
          status, vat_mode, vat_rate, subtotal, vat_amount, grand_total, wht_amount, net_received_amount,
          amount_in_words_th, payment_method, cash_amount, transfer_amount,
          cheque_bank, cheque_number, cheque_date, cheque_amount, payment_reference, notes, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)
        RETURNING id`,
        [
          Number(company.id),
          Number(customer.id),
          customNumber,
          draftRef,
          issueDate,
          paymentDate,
          taxPointDate,
          dto.vatMode ?? 'exclusive',
          totals.vatRate,
          totals.subtotal,
          totals.vatAmount,
          totals.grandTotal,
          totals.whtAmount,
          totals.netReceivedAmount,
          totals.amountInWordsTh,
          method,
          cashAmount,
          transferAmount,
          method === 'cheque' ? (dto.chequeBank ?? '').trim() : '',
          method === 'cheque' ? (dto.chequeNumber ?? '').trim() : '',
          method === 'cheque' ? (dto.chequeDate ?? '').trim() : '',
          chequeAmount,
          (dto.paymentReference ?? '').trim(),
          (dto.notes ?? '').trim() || String(company.default_notes ?? ''),
          userId,
        ],
        client,
      );

      const billId = Number(inserted!.id);
      for (let idx = 0; idx < dto.items.length; idx++) {
        const it = dto.items[idx];
        await client.query(
          `INSERT INTO bill_items (bill_id, line_no, invoice_id, invoice_number, invoice_date, description, amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            billId,
            idx + 1,
            it.invoiceId || null,
            (it.invoiceNumber ?? '').trim(),
            (it.invoiceDate ?? '').trim(),
            it.description.trim(),
            round2(Math.max(0, Number(it.amount) || 0)),
          ],
        );
      }

      return this.getById(billId, client);
    });
  }

  async updateDraft(id: number, dto: BillDto) {
    const existing = await this.getById(id);
    if (existing.status === 'cancelled') {
      throw new BadRequestException('เอกสารที่ยกเลิกแล้วไม่สามารถแก้ไขได้');
    }
    if (!dto.customerId) throw new BadRequestException('กรุณาเลือกลูกค้า');
    if (!dto.items || dto.items.length === 0) throw new BadRequestException('กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');

    const isIssued = existing.status === 'issued';
    const company = await this.getCompany();
    const customer = await this.getCustomer(dto.customerId);
    const issueDate = dto.issueDate || String(existing.issue_date);
    const paymentDate = dto.paymentDate || issueDate;
    const taxPointDate = dto.taxPointDate || paymentDate;

    const totals = calculateBillTotals({
      items: dto.items.map((it) => ({ amount: it.amount })),
      vatMode: dto.vatMode ?? 'exclusive',
      vatRate: dto.vatRate !== undefined ? Number(dto.vatRate) : Number(company.default_vat_rate ?? 7),
      whtAmount: dto.whtAmount ?? 0,
    });

    const method = ['cash', 'transfer', 'cheque'].includes(dto.paymentMethod) ? dto.paymentMethod : 'transfer';
    const cashAmount = method === 'cash' ? round2(dto.cashAmount ?? totals.netReceivedAmount) : 0;
    const transferAmount = method === 'transfer' ? round2(dto.transferAmount ?? totals.netReceivedAmount) : 0;
    const chequeAmount = method === 'cheque' ? round2(dto.chequeAmount ?? totals.netReceivedAmount) : 0;

    const customNumber = isIssued
      ? (dto.number ?? '').trim() || String(existing.number || '')
      : dto.number !== undefined
        ? dto.number.trim() || null
        : existing.number
          ? String(existing.number)
          : null;

    const oldLinkedInvoiceIds: number[] = (existing.items || [])
      .map((it: Record<string, any>) => Number(it.invoice_id))
      .filter((x: number) => Number.isFinite(x) && x > 0);
    const newLinkedInvoiceIds: number[] = dto.items
      .map((it) => Number(it.invoiceId))
      .filter((x) => Number.isFinite(x) && x > 0);

    const updated = await this.dbService.runInTransaction(async (client) => {
      if (customNumber) {
        const dup = await this.dbService.queryOne<{ id: number }>(
          'SELECT id FROM bills WHERE company_id = $1 AND number = $2 AND id != $3',
          [Number(company.id), customNumber, id],
          client,
        );
        if (dup) {
          throw new ConflictException(`เลขที่เอกสาร ${customNumber} ถูกใช้งานแล้ว`);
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

        await client.query(
          `UPDATE bills SET
            customer_id = $1, number = $2, issue_date = $3, payment_date = $4, tax_point_date = $5,
            vat_mode = $6, vat_rate = $7, subtotal = $8, vat_amount = $9, grand_total = $10,
            wht_amount = $11, net_received_amount = $12, amount_in_words_th = $13,
            payment_method = $14, cash_amount = $15, transfer_amount = $16,
            cheque_bank = $17, cheque_number = $18, cheque_date = $19, cheque_amount = $20,
            payment_reference = $21, notes = $22, customer_snapshot = $23, company_snapshot = $24,
            pdf_path = '', updated_at = NOW()
           WHERE id = $25`,
          [
            Number(customer.id),
            customNumber,
            issueDate,
            paymentDate,
            taxPointDate,
            dto.vatMode ?? 'exclusive',
            totals.vatRate,
            totals.subtotal,
            totals.vatAmount,
            totals.grandTotal,
            totals.whtAmount,
            totals.netReceivedAmount,
            totals.amountInWordsTh,
            method,
            cashAmount,
            transferAmount,
            method === 'cheque' ? (dto.chequeBank ?? '').trim() : '',
            method === 'cheque' ? (dto.chequeNumber ?? '').trim() : '',
            method === 'cheque' ? (dto.chequeDate ?? '').trim() : '',
            chequeAmount,
            (dto.paymentReference ?? '').trim(),
            (dto.notes ?? '').trim(),
            JSON.stringify(customerSnapshot),
            JSON.stringify(companySnapshot),
            id,
          ],
        );
        await client.query('DELETE FROM idempotency_keys WHERE endpoint = $1', [`issue-bill-${id}`]);
      } else {
        await client.query(
          `UPDATE bills SET
            customer_id = $1, number = $2, issue_date = $3, payment_date = $4, tax_point_date = $5,
            vat_mode = $6, vat_rate = $7, subtotal = $8, vat_amount = $9, grand_total = $10,
            wht_amount = $11, net_received_amount = $12, amount_in_words_th = $13,
            payment_method = $14, cash_amount = $15, transfer_amount = $16,
            cheque_bank = $17, cheque_number = $18, cheque_date = $19, cheque_amount = $20,
            payment_reference = $21, notes = $22, updated_at = NOW()
           WHERE id = $23`,
          [
            Number(customer.id),
            customNumber,
            issueDate,
            paymentDate,
            taxPointDate,
            dto.vatMode ?? 'exclusive',
            totals.vatRate,
            totals.subtotal,
            totals.vatAmount,
            totals.grandTotal,
            totals.whtAmount,
            totals.netReceivedAmount,
            totals.amountInWordsTh,
            method,
            cashAmount,
            transferAmount,
            method === 'cheque' ? (dto.chequeBank ?? '').trim() : '',
            method === 'cheque' ? (dto.chequeNumber ?? '').trim() : '',
            method === 'cheque' ? (dto.chequeDate ?? '').trim() : '',
            chequeAmount,
            (dto.paymentReference ?? '').trim(),
            (dto.notes ?? '').trim(),
            id,
          ],
        );
      }

      await client.query('DELETE FROM bill_items WHERE bill_id = $1', [id]);
      for (let idx = 0; idx < dto.items.length; idx++) {
        const it = dto.items[idx];
        await client.query(
          `INSERT INTO bill_items (bill_id, line_no, invoice_id, invoice_number, invoice_date, description, amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            id,
            idx + 1,
            it.invoiceId || null,
            (it.invoiceNumber ?? '').trim(),
            (it.invoiceDate ?? '').trim(),
            it.description.trim(),
            round2(Math.max(0, Number(it.amount) || 0)),
          ],
        );
      }

      if (isIssued) {
        await this.recomputeLinkedInvoicePayments([...oldLinkedInvoiceIds, ...newLinkedInvoiceIds], client);
      }

      return this.getById(id, client);
    });

    if (isIssued && existing.pdf_path) {
      this.pdfRenderer.deleteStoredPdf(String(existing.pdf_path));
    }

    return updated;
  }

  private async recomputeLinkedInvoicePayments(invoiceIds: number[], runner: SqlRunner): Promise<void> {
    const uniqueIds = [...new Set(invoiceIds.filter((x) => Number.isFinite(x) && x > 0))];
    for (const invId of uniqueIds) {
      const inv = await this.dbService.queryOne<{
        id: number;
        net_total: number;
        grand_total: number;
        vat_mode: string;
        vat_rate: number;
      }>('SELECT id, net_total, grand_total, vat_mode, vat_rate FROM invoices WHERE id = $1', [invId], runner);
      if (!inv) continue;

      const rows = await this.dbService.query<{
        amount: number;
        vat_mode: string;
        vat_rate: number;
        subtotal: number;
        grand_total: number;
      }>(
        `SELECT bi.amount, b.vat_mode, b.vat_rate, b.subtotal, b.grand_total
         FROM bill_items bi
         JOIN bills b ON b.id = bi.bill_id
         WHERE bi.invoice_id = $1 AND b.status = 'issued'`,
        [invId],
        runner,
      );

      let paidSatang = 0;
      for (const r of rows) {
        if (r.vat_mode === 'exclusive' && r.subtotal > 0) {
          const withVat = round2((Number(r.amount) * Number(r.grand_total)) / Number(r.subtotal));
          paidSatang += toSatang(withVat);
        } else {
          paidSatang += toSatang(Number(r.amount));
        }
      }
      const paidAmount = Math.min(Number(inv.grand_total), fromSatang(paidSatang));
      const targetSatang = toSatang(Number(inv.grand_total));
      const status =
        paidSatang <= 0 ? 'unpaid' : paidSatang >= targetSatang - 1 ? 'paid' : 'partially_paid';

      await runner.query('UPDATE invoices SET paid_amount = $1, payment_status = $2, updated_at = NOW() WHERE id = $3', [
        paidAmount,
        status,
        invId,
      ]);
    }
  }

  async issue(id: number, userId: number, idempotencyKey?: string) {
    if (idempotencyKey) {
      const cached = await this.dbService.queryOne<{ response_json: string }>(
        'SELECT response_json FROM idempotency_keys WHERE key = $1 AND endpoint = $2',
        [idempotencyKey, `issue-bill-${id}`],
      );
      if (cached) return JSON.parse(cached.response_json);
    }

    const issued = await this.dbService.runInTransaction(async (client) => {
      const existing = await this.getById(id, client);
      if (existing.status === 'issued') return existing;
      if (existing.status !== 'draft') {
        throw new BadRequestException('ไม่สามารถออกเอกสารที่ถูกยกเลิกแล้วได้');
      }

      const linkedInvoiceIds: number[] = (existing.items || [])
        .map((it: Record<string, any>) => Number(it.invoice_id))
        .filter((x: number) => Number.isFinite(x) && x > 0);

      for (const invId of [...new Set(linkedInvoiceIds)]) {
        const inv = await this.dbService.queryOne<{ id: number; number: string; status: string; payment_status: string }>(
          'SELECT id, number, status, payment_status FROM invoices WHERE id = $1 FOR UPDATE',
          [invId],
          client,
        );
        if (!inv || inv.status !== 'issued') {
          throw new BadRequestException(`ใบแจ้งหนี้อ้างอิง #${invId} ยังไม่ได้ออกเอกสารจริง`);
        }
        if (inv.payment_status === 'paid') {
          throw new BadRequestException(`ใบแจ้งหนี้ ${inv.number} ชำระครบแล้ว ไม่สามารถออกใบเสร็จซ้ำได้`);
        }
      }

      const company = await this.getCompany(client);
      const customer = await this.getCustomer(Number(existing.customer_id), client);
      // ใบเสร็จใช้เลขที่ที่ระบุเอง (ถ้ามี) หรือใช้เลขที่เดียวกับใบแจ้งหนี้ที่อ้างอิง ไม่เช่นนั้นใช้เลขรันนิ่งของใบเสร็จ
      let docNumber = '';
      const existingNum = String(existing.number || '').trim();
      if (existingNum) {
        const dup = await this.dbService.queryOne<{ id: number }>(
          'SELECT id FROM bills WHERE company_id = $1 AND number = $2 AND id != $3',
          [Number(company.id), existingNum, id],
          client,
        );
        if (dup) {
          throw new ConflictException(`เลขที่เอกสาร ${existingNum} ถูกใช้งานแล้ว`);
        }
        docNumber = existingNum;
      } else {
        const firstInvId = linkedInvoiceIds[0];
        if (firstInvId) {
          const refInv = await this.dbService.queryOne<{ number: string }>(
            'SELECT number FROM invoices WHERE id = $1',
            [firstInvId],
            client,
          );
          const base = String(refInv?.number || '');
          if (base) {
            const used = await this.dbService.query<{ number: string }>(
              'SELECT number FROM bills WHERE company_id = $1 AND (number = $2 OR number LIKE $3)',
              [Number(company.id), base, `${base}-%`],
              client,
            );
            docNumber = used.length === 0 ? base : `${base}-${used.length + 1}`;
          }
        }
        if (!docNumber) {
          while (true) {
            const { period, seq } = await this.nextPeriodSeq(
              Number(company.id),
              String(existing.issue_date),
              client,
              String(company.bill_prefix || ''),
            );
            const candidate = `${company.bill_prefix}${period}${String(seq).padStart(4, '0')}`;
            const used = await this.dbService.queryOne<{ id: number }>(
              'SELECT id FROM bills WHERE company_id = $1 AND number = $2',
              [Number(company.id), candidate],
              client,
            );
            if (!used) {
              docNumber = candidate;
              break;
            }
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
        `UPDATE bills SET
          number = $1, status = 'issued', customer_snapshot = $2, company_snapshot = $3,
          issued_by = $4, issued_at = NOW(), updated_at = NOW()
         WHERE id = $5`,
        [docNumber, JSON.stringify(customerSnapshot), JSON.stringify(companySnapshot), userId, id],
      );

      await this.recomputeLinkedInvoicePayments(linkedInvoiceIds, client);
      return this.getById(id, client);
    });

    try {
      const pdfBuf = await this.generatePdfBuffer(id, 'all');
      const relPath = `bills/${issued.number}.pdf`;
      this.pdfRenderer.saveImmutablePdf(relPath, pdfBuf);
      await this.dbService.query('UPDATE bills SET pdf_path = $1 WHERE id = $2', [relPath, id]);
    } catch {
      // Fallback: PDF renders on demand
    }

    const result = await this.getById(id);
    if (idempotencyKey) {
      await this.dbService.query(
        `INSERT INTO idempotency_keys (key, endpoint, response_json)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET response_json = EXCLUDED.response_json`,
        [idempotencyKey, `issue-bill-${id}`, JSON.stringify(result)],
      );
    }
    return result;
  }

  async cancel(id: number, reason: string) {
    return this.dbService.runInTransaction(async (client) => {
      const existing = await this.getById(id, client);
      if (existing.status === 'cancelled') {
        throw new BadRequestException('เอกสารถูกยกเลิกไปแล้ว');
      }
      await client.query(
        "UPDATE bills SET status = 'cancelled', cancel_reason = $1, cancelled_at = NOW(), updated_at = NOW() WHERE id = $2",
        [(reason ?? '').trim() || 'ยกเลิกเอกสาร', id],
      );

      const linkedInvoiceIds: number[] = (existing.items || [])
        .map((it: Record<string, any>) => Number(it.invoice_id))
        .filter((x: number) => Number.isFinite(x) && x > 0);
      await this.recomputeLinkedInvoicePayments(linkedInvoiceIds, client);
      return this.getById(id, client);
    });
  }

  async remove(id: number) {
    const removed = await this.dbService.runInTransaction(async (client) => {
      const existing = await this.getById(id, client);
      const linkedInvoiceIds: number[] = (existing.items || [])
        .map((it: Record<string, any>) => Number(it.invoice_id))
        .filter((x: number) => Number.isFinite(x) && x > 0);

      await client.query('DELETE FROM idempotency_keys WHERE endpoint = $1', [`issue-bill-${id}`]);
      await client.query('DELETE FROM bills WHERE id = $1', [id]);
      await this.recomputeLinkedInvoicePayments(linkedInvoiceIds, client);

      if (existing.number) {
        const company = await this.getCompany(client);
        const prefixStr = String(company.bill_prefix || '');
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

  async buildRenderData(id: number): Promise<BillRenderData> {
    const bill = await this.getById(id);
    const company = await this.getCompany();
    const useSnapshot = bill.status === 'issued' || bill.status === 'cancelled';

    const companySnap: CompanySnapshot =
      useSnapshot && bill.company_snapshot_parsed?.name_th
        ? (bill.company_snapshot_parsed as CompanySnapshot)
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
      useSnapshot && bill.customer_snapshot_parsed?.name
        ? (bill.customer_snapshot_parsed as CustomerSnapshot)
        : {
            name: String(bill.customer_name),
            address: String(bill.customer_address || ''),
            tax_id: String(bill.customer_tax_id || ''),
            branch_type: (bill.customer_branch_type as 'head_office' | 'branch') || 'head_office',
            branch_code: String(bill.customer_branch_code || ''),
          };

    return {
      number: String(bill.number || bill.draft_ref),
      issue_date: String(bill.issue_date),
      payment_date: String(bill.payment_date || bill.issue_date),
      subtotal: Number(bill.subtotal || 0),
      vat_rate: Number(bill.vat_rate || 0),
      vat_amount: Number(bill.vat_amount || 0),
      grand_total: Number(bill.grand_total || 0),
      wht_amount: Number(bill.wht_amount || 0),
      net_received_amount: Number(bill.net_received_amount || 0),
      amount_in_words_th: String(bill.amount_in_words_th || ''),
      payment_method: (bill.payment_method as 'cash' | 'transfer' | 'cheque') || 'transfer',
      cash_amount: Number(bill.cash_amount || 0),
      transfer_amount: Number(bill.transfer_amount || 0),
      cheque_bank: String(bill.cheque_bank || ''),
      cheque_number: String(bill.cheque_number || ''),
      cheque_date: String(bill.cheque_date || ''),
      cheque_amount: Number(bill.cheque_amount || 0),
      notes: String(bill.notes || '').trim() || String(company.default_notes || ''),
      company: companySnap,
      customer: customerSnap,
      items: (bill.items || []).map((it: Record<string, any>) => ({
        line_no: Number(it.line_no),
        description: String(it.description),
        invoice_number: String(it.invoice_number || ''),
        invoice_date: String(it.invoice_date || ''),
        amount: Number(it.amount || 0),
      })),
    };
  }

  async getPrintableHtml(id: number, copyMode: BillCopyMode = 'all'): Promise<string> {
    return this.pdfRenderer.buildBillHtml(await this.buildRenderData(id), copyMode);
  }

  async generatePdfBuffer(id: number, copyMode: BillCopyMode = 'all'): Promise<Buffer> {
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
      const bill = await this.getById(id);
      const buf = await this.generatePdfBuffer(id, 'all');
      const fname = `${bill.number || bill.draft_ref}.pdf`;
      archive.append(buf, { name: fname });
    }
    await archive.finalize();
    return done;
  }

  async exportExcel(query: Record<string, string>): Promise<Buffer> {
    const res = await this.list({ ...query, page: '1', pageSize: '100' });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Bills');
    sheet.addRow([
      'เลขที่เอกสาร',
      'วันที่ออก',
      'วันที่รับเงิน',
      'ลูกค้า',
      'วิธีชำระ',
      'ยอดก่อนภาษี',
      'VAT',
      'ยอดสุทธิ',
      'สถานะเอกสาร',
    ]);
    for (const row of res.items as Array<Record<string, unknown>>) {
      sheet.addRow([
        row.number || row.draft_ref,
        row.issue_date,
        row.payment_date,
        row.customer_name,
        row.payment_method,
        row.subtotal,
        row.vat_amount,
        row.grand_total,
        row.status,
      ]);
    }
    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
  }
}
