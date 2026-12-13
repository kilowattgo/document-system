import { describe, it, before, after, beforeEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { Pool } from 'pg';
import {
  calculateBillTotals,
  calculateExpenseLine,
  calculateInvoiceTotals,
  calculateTransactionTotals,
  toThaiBahtText,
} from '../src/common/billing-math';
import { DatabaseService } from '../src/database/database.service';
import { PdfRendererService } from '../src/documents/pdf-renderer.service';
import { InvoicesService } from '../src/invoices/invoices.service';
import { BillsService } from '../src/bills/bills.service';
import { SuppliersService } from '../src/suppliers/suppliers.service';
import { TransactionsService } from '../src/transactions/transactions.service';
import { ReportsService } from '../src/reports/reports.service';

const BASE_PG =
  process.env.TEST_POSTGRES_ADMIN_URL || 'postgresql://billing_user:billing_pass@localhost:5438/taweesak_billing';
const TEST_DB_NAME = 'taweesak_billing_test';
const TEST_DB_URL = BASE_PG.replace(/\/[^/]+$/, `/${TEST_DB_NAME}`);

describe('Billing Math & Thai BAHTTEXT', () => {
  it('converts sample amounts from invoice-bill.xlsx to Thai words accurately', () => {
    assert.equal(toThaiBahtText(0), 'ศูนย์บาทถ้วน');
    assert.equal(toThaiBahtText(1396.35), 'หนึ่งพันสามร้อยเก้าสิบหกบาทสามสิบห้าสตางค์');
    assert.equal(toThaiBahtText(2606.52), 'สองพันหกร้อยหกบาทห้าสิบสองสตางค์');
    assert.equal(toThaiBahtText(21), 'ยี่สิบเอ็ดบาทถ้วน');
    assert.equal(toThaiBahtText(1000000), 'หนึ่งล้านบาทถ้วน');
  });

  it('calculates VAT exclusive and WHT accurately', () => {
    const res = calculateInvoiceTotals({
      items: [{ qty: 15, unitPrice: 87 }],
      vatMode: 'exclusive',
      vatRate: 7,
      whtRate: 3,
    });
    assert.equal(res.subtotal, 1305);
    assert.equal(res.vatAmount, 91.35);
    assert.equal(res.grandTotal, 1396.35);
    assert.equal(res.whtAmount, 39.15);
    assert.equal(res.netTotal, 1357.2);
  });

  it('calculates VAT inclusive, zero, and exempt modes', () => {
    const inc = calculateInvoiceTotals({
      items: [{ qty: 1, unitPrice: 107 }],
      vatMode: 'inclusive',
      vatRate: 7,
    });
    assert.equal(inc.taxableBase, 100);
    assert.equal(inc.vatAmount, 7);
    assert.equal(inc.grandTotal, 107);

    const zero = calculateInvoiceTotals({
      items: [{ qty: 2, unitPrice: 500 }],
      vatMode: 'zero',
      vatRate: 7,
    });
    assert.equal(zero.vatRate, 0);
    assert.equal(zero.vatAmount, 0);
    assert.equal(zero.grandTotal, 1000);

    const bill = calculateBillTotals({
      items: [{ amount: 756 }, { amount: 1680 }],
      vatMode: 'exclusive',
      vatRate: 7,
    });
    assert.equal(bill.subtotal, 2436);
    assert.equal(bill.vatAmount, 170.52);
    assert.equal(bill.grandTotal, 2606.52);
  });

  it('calculates expense VAT modes and gross profit using gross paid cost', () => {
    // Spec example: buy 1,441 no VAT, sell 3,900 ex VAT 7% => VAT 273, Invoice 4,173, Profit 2,459
    const ex1 = calculateTransactionTotals({
      items: [{ qty: 1, unitPrice: 3900 }],
      expenses: [{ amount: 1441, vatMode: 'none' }],
      vatMode: 'exclusive',
      vatRate: 7,
    });
    assert.equal(ex1.sales.vatAmount, 273);
    assert.equal(ex1.sales.grandTotal, 4173);
    assert.equal(ex1.totalExpenseGross, 1441);
    assert.equal(ex1.grossProfit, 2459);

    // Inclusive VAT expense: 1070 gross = 1000 net + 70 VAT, gross cost still 1070
    const incExp = calculateExpenseLine({ amount: 1070, vatMode: 'inclusive', vatRate: 7 });
    assert.equal(incExp.netAmount, 1000);
    assert.equal(incExp.vatAmount, 70);
    assert.equal(incExp.grossAmount, 1070);
  });
});

describe('Invoice & Bill Lifecycle (Docker PostgreSQL)', () => {
  let dbService: DatabaseService;
  let invoicesService: InvoicesService;
  let billsService: BillsService;
  let suppliersService: SuppliersService;
  let transactionsService: TransactionsService;
  let reportsService: ReportsService;

  before(async () => {
    const adminPool = new Pool({ connectionString: BASE_PG });
    const exists = await adminPool.query('SELECT 1 FROM pg_database WHERE datname = $1', [TEST_DB_NAME]);
    if (exists.rowCount === 0) {
      await adminPool.query(`CREATE DATABASE ${TEST_DB_NAME}`);
    }
    await adminPool.end();

    process.env.DATABASE_URL = TEST_DB_URL;
    dbService = new DatabaseService();
    await dbService.onModuleInit();

    const pdfMock = {
      buildInvoiceHtml: () => '<html><body>inv</body></html>',
      buildBillHtml: () => '<html><body>bill</body></html>',
      renderHtmlToPdfBuffer: async () => Buffer.from('%PDF-1.4 mock'),
      saveImmutablePdf: (name: string) => name,
      readStoredPdf: () => null,
      deleteStoredPdf: () => { },
    } as unknown as PdfRendererService;

    invoicesService = new InvoicesService(dbService, pdfMock);
    billsService = new BillsService(dbService, pdfMock);
    suppliersService = new SuppliersService(dbService);
    transactionsService = new TransactionsService(dbService, invoicesService);
    reportsService = new ReportsService(dbService, pdfMock);
  });

  beforeEach(async () => {
    await dbService.query(
      'TRUNCATE bill_items, bills, invoice_items, invoices, purchase_expenses, sales_transaction_items, sales_transactions, suppliers, document_sequences, idempotency_keys, audit_logs RESTART IDENTITY CASCADE',
    );
  });

  after(async () => {
    await dbService.onModuleDestroy();
  });

  it('issues invoice atomically, converts to bill, updates payment status, and reverts on cancel', async () => {
    const draft = await invoicesService.createDraft(
      {
        customerId: 1,
        poNumber: 'PO-2610-1702',
        issueDate: '2026-12-11',
        vatMode: 'exclusive',
        vatRate: 7,
        items: [{ productId: 1, description: 'หลอดไฟตู้เย็น 3000K', qty: 15, unit: 'หลอด', unitPrice: 87 }],
      },
      1,
    );

    assert.equal(draft.status, 'draft');
    assert.equal(draft.grand_total, 1396.35);

    const issued = await invoicesService.issue(draft.id, 1, 'idem-inv-1');
    assert.equal(issued.status, 'issued');
    assert.equal(issued.number, 'IV2026120001');
    assert.equal(issued.payment_status, 'unpaid');

    const retried = await invoicesService.issue(draft.id, 1, 'idem-inv-1');
    assert.equal(retried.number, 'IV2026120001');

    const billDraft = await billsService.createDraftFromInvoices(
      { invoiceIds: [issued.id], issueDate: '2026-12-11', paymentMethod: 'transfer' },
      1,
    );
    assert.equal(billDraft.grand_total, 1396.35);

    const billIssued = await billsService.issue(billDraft.id, 1, 'idem-bill-1');
    assert.equal(billIssued.status, 'issued');
    assert.equal(billIssued.number, 'IV2026120001');

    const afterBillInv = await invoicesService.getById(issued.id);
    assert.equal(afterBillInv.payment_status, 'paid');
    assert.equal(afterBillInv.paid_amount, 1396.35);

    await assert.rejects(() => billsService.createDraftFromInvoices({ invoiceIds: [issued.id] }, 1));

    await billsService.cancel(billIssued.id, 'ทดสอบยกเลิก');
    const revertedInv = await invoicesService.getById(issued.id);
    assert.equal(revertedInv.payment_status, 'unpaid');
    assert.equal(revertedInv.paid_amount, 0);
  });

  it('prevents duplicate billing in the same billing period on bulkGenerateDrafts', async () => {
    const inv = await invoicesService.createDraft(
      {
        customerId: 1,
        issueDate: '2026-11-05',
        billingPeriod: '2026-11',
        items: [{ description: 'สินค้า A', qty: 1, unitPrice: 100 }],
      },
      1,
    );

    const samePeriodRes = await invoicesService.bulkGenerateDrafts(
      { sourceInvoiceIds: [inv.id], issueDate: '2026-11-20', billingPeriod: '2026-11' },
      1,
    );
    assert.equal(samePeriodRes.createdCount, 0);
    assert.equal(samePeriodRes.skippedCount, 1);

    const nextPeriodRes = await invoicesService.bulkGenerateDrafts(
      { sourceInvoiceIds: [inv.id], issueDate: '2026-12-05', billingPeriod: '2026-12' },
      1,
    );
    assert.equal(nextPeriodRes.createdCount, 1);
    assert.equal(nextPeriodRes.skippedCount, 0);
  });

  it('allows editing issued invoice and bill, and deleting issued bill reverts payment and frees number', async () => {
    const invDraft = await invoicesService.createDraft(
      {
        customerId: 1,
        issueDate: '2026-12-12',
        vatMode: 'exclusive',
        vatRate: 7,
        items: [{ description: 'ท่อ PVC 4 นิ้ว', qty: 2, unit: 'เส้น', unitPrice: 500 }],
      },
      1,
    );
    const invIssued = await invoicesService.issue(invDraft.id, 1);
    assert.equal(invIssued.number, 'IV2026120001');
    assert.equal(invIssued.grand_total, 1070);

    const invEdited = await invoicesService.updateDraft(invIssued.id, {
      customerId: 1,
      number: 'IV2026120099',
      issueDate: '2026-12-12',
      vatMode: 'exclusive',
      vatRate: 7,
      items: [{ description: 'ท่อ PVC 4 นิ้ว (แก้ไข)', qty: 3, unit: 'เส้น', unitPrice: 500 }],
    });
    assert.equal(invEdited.status, 'issued');
    assert.equal(invEdited.number, 'IV2026120099');
    assert.equal(invEdited.grand_total, 1605);
    assert.equal(invEdited.items[0].description, 'ท่อ PVC 4 นิ้ว (แก้ไข)');

    const billDraft = await billsService.createDraftFromInvoices(
      { invoiceIds: [invIssued.id], issueDate: '2026-12-12', paymentMethod: 'transfer' },
      1,
    );
    const billIssued = await billsService.issue(billDraft.id, 1);
    assert.equal(billIssued.number, 'IV2026120099');
    assert.equal(billIssued.grand_total, 1605);

    const invPaid = await invoicesService.getById(invIssued.id);
    assert.equal(invPaid.payment_status, 'paid');

    const billEdited = await billsService.updateDraft(billIssued.id, {
      customerId: 1,
      number: 'IV2026120099',
      issueDate: '2026-12-12',
      paymentDate: '2026-12-12',
      paymentMethod: 'cash',
      vatMode: 'exclusive',
      vatRate: 7,
      items: [
        {
          invoiceId: invIssued.id,
          invoiceNumber: 'IV2026120099',
          invoiceDate: '2026-12-12',
          description: 'ท่อ PVC 4 นิ้ว (แบ่งชำระ)',
          amount: 1000,
        },
      ],
    });
    assert.equal(billEdited.status, 'issued');
    assert.equal(billEdited.payment_method, 'cash');
    assert.equal(billEdited.grand_total, 1070);

    const invPartial = await invoicesService.getById(invIssued.id);
    assert.equal(invPartial.payment_status, 'partially_paid');

    await billsService.remove(billIssued.id);
    const invUnpaid = await invoicesService.getById(invIssued.id);
    assert.equal(invUnpaid.payment_status, 'unpaid');
    assert.equal(invUnpaid.paid_amount, 0);

    const billReusedDraft = await billsService.createDraftFromInvoices(
      { invoiceIds: [invIssued.id], issueDate: '2026-12-12', paymentMethod: 'transfer' },
      1,
    );
    const billReusedIssued = await billsService.issue(billReusedDraft.id, 1);
    assert.equal(billReusedIssued.number, 'IV2026120099');
  });

  it('tracks sales transaction costs, generates invoice, and summarizes monthly profit & VAT', async () => {
    const sup = (await suppliersService.create({ name: 'ร้านวัสดุก่อสร้าง A' })) as { id: number };
    const tx = await transactionsService.create(
      {
        customerId: 1,
        transactionDate: '2026-10-15',
        poNumber: 'PO-2610-9901',
        deliveryStatus: 'delivered',
        vatMode: 'exclusive',
        vatRate: 7,
        items: [{ description: 'อุปกรณ์ไฟฟ้าชุดใหญ่', qty: 1, unit: 'ชุด', unitPrice: 3900 }],
        expenses: [
          {
            supplierId: sup.id,
            description: 'ซื้ออุปกรณ์ไฟฟ้า',
            payerName: 'O',
            fundSource: 'personal',
            vatMode: 'exclusive',
            vatRate: 7,
            amount: 1000,
            vatEligible: true,
          },
          {
            description: 'ค่าขนส่ง',
            payerName: 'กองกลาง',
            fundSource: 'central',
            vatMode: 'none',
            amount: 371,
          },
        ],
      },
      1,
    );

    // Cost: (1000 + 70 VAT = 1070) + 371 = 1441 gross; Sales: 3900 + 273 VAT = 4173; Profit = 2459
    assert.equal(tx.total_expense_gross, 1441);
    assert.equal(tx.total_input_vat, 70);
    assert.equal(tx.gross_profit, 2459);

    const invDraft = await transactionsService.generateInvoice(tx.id, 1);
    const invIssued = await invoicesService.issue(invDraft.id, 1);

    const reportBeforePay = await reportsService.getMonthlyReport({ month: '2026-10' });
    assert.equal(reportBeforePay.summary.salesBeforeVat, 3900);
    assert.equal(reportBeforePay.summary.totalExpenseGross, 1441);
    assert.equal(reportBeforePay.summary.grossProfit, 2459);
    assert.equal(reportBeforePay.summary.outputVat, 273);
    assert.equal(reportBeforePay.summary.eligibleInputVat, 70);
    assert.equal(reportBeforePay.summary.netVat, 203);
    assert.equal(reportBeforePay.summary.totalOutstanding, 4173);

    const billDraft = await billsService.createDraftFromInvoices(
      { invoiceIds: [invIssued.id], issueDate: '2026-10-20', paymentDate: '2026-10-20', paymentMethod: 'transfer' },
      1,
    );
    await billsService.issue(billDraft.id, 1);

    const reportAfterPay = await reportsService.getMonthlyReport({ month: '2026-10' });
    assert.equal(reportAfterPay.summary.receivedInMonth, 4173);
    assert.equal(reportAfterPay.summary.totalOutstanding, 0);
  });

  it('self-heals auto-numbering sequence after permanent deletion of issued invoices', async () => {
    const d1 = await invoicesService.createDraft(
      { customerId: 1, issueDate: '2026-12-03', items: [{ description: 'A', qty: 1, unitPrice: 100 }] },
      1,
    );
    const i1 = await invoicesService.issue(d1.id, 1);
    assert.equal(i1.number, 'IV2026120001');

    const d2 = await invoicesService.createDraft(
      { customerId: 1, issueDate: '2026-12-03', items: [{ description: 'B', qty: 1, unitPrice: 200 }] },
      1,
    );
    const i2 = await invoicesService.issue(d2.id, 1);
    assert.equal(i2.number, 'IV2026120002');

    await invoicesService.remove(i1.id);
    await invoicesService.remove(i2.id);

    const d3 = await invoicesService.createDraft(
      { customerId: 1, issueDate: '2026-12-03', items: [{ description: 'C', qty: 1, unitPrice: 300 }] },
      1,
    );
    const i3 = await invoicesService.issue(d3.id, 1);
    assert.equal(i3.number, 'IV2026120001');
  });
});
