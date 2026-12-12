import { describe, it, before, after, beforeEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { Pool } from 'pg';
import { calculateBillTotals, calculateInvoiceTotals, toThaiBahtText } from '../src/common/billing-math';
import { DatabaseService } from '../src/database/database.service';
import { PdfRendererService } from '../src/documents/pdf-renderer.service';
import { InvoicesService } from '../src/invoices/invoices.service';
import { BillsService } from '../src/bills/bills.service';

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
});

describe('Invoice & Bill Lifecycle (Docker PostgreSQL)', () => {
  let dbService: DatabaseService;
  let invoicesService: InvoicesService;
  let billsService: BillsService;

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
      deleteStoredPdf: () => {},
    } as unknown as PdfRendererService;

    invoicesService = new InvoicesService(dbService, pdfMock);
    billsService = new BillsService(dbService, pdfMock);
  });

  beforeEach(async () => {
    await dbService.query(
      'TRUNCATE bill_items, bills, invoice_items, invoices, document_sequences, idempotency_keys, audit_logs RESTART IDENTITY CASCADE',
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
});
