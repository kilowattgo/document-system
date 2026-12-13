import { Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { fromSatang, round2, toSatang } from '../common/billing-math';
import { DatabaseService } from '../database/database.service';
import { PdfRendererService } from '../documents/pdf-renderer.service';

export interface MonthlyReportRow {
  rowKey: string;
  sourceType: 'transaction' | 'invoice';
  transactionId: number | null;
  refCode: string;
  invoiceId: number | null;
  invoiceNumber: string;
  invoiceStatus: string;
  date: string;
  customerId: number;
  customerName: string;
  poNumber: string;
  description: string;
  payers: string;
  purchaseExpenseNet: number;
  inputVat: number;
  eligibleInputVat: number;
  totalExpenseGross: number;
  salesBeforeVat: number;
  outputVat: number;
  salesGrandTotal: number;
  grossProfit: number;
  profitMargin: number | null;
  deliveryStatus: string;
  paymentStatus: string;
  receivedAmount: number;
  outstandingAmount: number;
  remark: string;
}

function escHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(n: number): string {
  return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function addMonthsYm(ym: string, delta: number): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly pdfRenderer: PdfRendererService,
  ) {}

  normalizeMonth(raw?: string): string {
    if (raw && /^\d{4}-\d{2}$/.test(raw.trim())) {
      return raw.trim();
    }
    return new Date().toISOString().slice(0, 7);
  }

  async getMonthlyReport(query: {
    month?: string;
    customerId?: string;
    payer?: string;
    paymentStatus?: string;
    deliveryStatus?: string;
  }) {
    const month = this.normalizeMonth(query.month);
    const monthPrefix = `${month}%`;

    const txRows = await this.dbService.query<Record<string, any>>(
      `SELECT
        t.id AS transaction_id, t.ref_code, t.transaction_date, t.po_number, t.delivery_status, t.notes,
        t.customer_id, c.name AS customer_name,
        t.sales_subtotal, t.sales_vat_amount, t.sales_grand_total,
        t.total_expense_net, t.total_input_vat, t.total_expense_gross,
        inv.id AS invoice_id, COALESCE(inv.number, inv.draft_ref) AS invoice_number,
        inv.status AS invoice_status, inv.payment_status AS invoice_payment_status,
        inv.issue_date AS invoice_issue_date, inv.taxable_base AS inv_taxable_base,
        inv.vat_amount AS inv_vat_amount, inv.grand_total AS inv_grand_total, inv.paid_amount AS inv_paid_amount,
        COALESCE(items_agg.desc_list, '') AS item_desc,
        COALESCE(exp_agg.payers, '') AS payers,
        COALESCE(exp_agg.eligible_input_vat, 0) AS eligible_input_vat
       FROM sales_transactions t
       JOIN customers c ON c.id = t.customer_id
       LEFT JOIN LATERAL (
         SELECT i.*
         FROM invoices i
         WHERE i.transaction_id = t.id AND i.status != 'cancelled'
         ORDER BY i.id DESC
         LIMIT 1
       ) inv ON TRUE
       LEFT JOIN LATERAL (
         SELECT STRING_AGG(si.description, ', ' ORDER BY si.line_no) AS desc_list
         FROM sales_transaction_items si
         WHERE si.transaction_id = t.id
       ) items_agg ON TRUE
       LEFT JOIN LATERAL (
         SELECT
           STRING_AGG(DISTINCT NULLIF(TRIM(pe.payer_name), ''), ', ') AS payers,
           COALESCE(SUM(CASE WHEN pe.vat_eligible THEN pe.vat_amount ELSE 0 END), 0) AS eligible_input_vat
         FROM purchase_expenses pe
         WHERE pe.transaction_id = t.id
       ) exp_agg ON TRUE
       WHERE t.status = 'active'
         AND COALESCE(NULLIF(inv.issue_date, ''), t.transaction_date) LIKE $1
       ORDER BY COALESCE(NULLIF(inv.issue_date, ''), t.transaction_date) ASC, t.id ASC`,
      [monthPrefix],
    );

    const standaloneInvRows = await this.dbService.query<Record<string, any>>(
      `SELECT
        i.id AS invoice_id, COALESCE(i.number, i.draft_ref) AS invoice_number,
        i.issue_date, i.po_number, i.status AS invoice_status, i.payment_status AS invoice_payment_status,
        i.customer_id, c.name AS customer_name,
        i.taxable_base, i.vat_amount, i.grand_total, i.paid_amount, i.notes,
        COALESCE(items_agg.desc_list, '') AS item_desc
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       LEFT JOIN LATERAL (
         SELECT STRING_AGG(ii.description, ', ' ORDER BY ii.line_no) AS desc_list
         FROM invoice_items ii
         WHERE ii.invoice_id = i.id
       ) items_agg ON TRUE
       WHERE i.transaction_id IS NULL
         AND i.status = 'issued'
         AND i.issue_date LIKE $1
       ORDER BY i.issue_date ASC, i.id ASC`,
      [monthPrefix],
    );

    const allRows: MonthlyReportRow[] = [];

    for (const r of txRows) {
      const hasInv = Boolean(r.invoice_id);
      const salesBeforeVat = hasInv ? Number(r.inv_taxable_base || 0) : Number(r.sales_subtotal || 0);
      const outputVat = hasInv ? Number(r.inv_vat_amount || 0) : Number(r.sales_vat_amount || 0);
      const salesGrandTotal = hasInv ? Number(r.inv_grand_total || 0) : Number(r.sales_grand_total || 0);
      const purchaseExpenseNet = Number(r.total_expense_net || 0);
      const inputVat = Number(r.total_input_vat || 0);
      const eligibleInputVat = Number(r.eligible_input_vat || 0);
      const totalExpenseGross = Number(r.total_expense_gross || 0);
      const grossProfit = fromSatang(toSatang(salesBeforeVat) - toSatang(totalExpenseGross));
      const profitMargin = salesBeforeVat > 0 ? round2((grossProfit / salesBeforeVat) * 100) : null;
      const receivedAmount = hasInv ? Number(r.inv_paid_amount || 0) : 0;
      const outstandingAmount = Math.max(0, fromSatang(toSatang(salesGrandTotal) - toSatang(receivedAmount)));

      allRows.push({
        rowKey: `tx-${r.transaction_id}`,
        sourceType: 'transaction',
        transactionId: Number(r.transaction_id),
        refCode: String(r.ref_code),
        invoiceId: hasInv ? Number(r.invoice_id) : null,
        invoiceNumber: hasInv ? String(r.invoice_number) : '',
        invoiceStatus: hasInv ? String(r.invoice_status) : 'none',
        date: String(r.invoice_issue_date || r.transaction_date),
        customerId: Number(r.customer_id),
        customerName: String(r.customer_name),
        poNumber: String(r.po_number || ''),
        description: String(r.item_desc || ''),
        payers: String(r.payers || ''),
        purchaseExpenseNet,
        inputVat,
        eligibleInputVat,
        totalExpenseGross,
        salesBeforeVat,
        outputVat,
        salesGrandTotal,
        grossProfit,
        profitMargin,
        deliveryStatus: String(r.delivery_status || 'pending'),
        paymentStatus: hasInv ? String(r.invoice_payment_status) : 'unpaid',
        receivedAmount,
        outstandingAmount,
        remark: String(r.notes || ''),
      });
    }

    for (const r of standaloneInvRows) {
      const salesBeforeVat = Number(r.taxable_base || 0);
      const outputVat = Number(r.vat_amount || 0);
      const salesGrandTotal = Number(r.grand_total || 0);
      const receivedAmount = Number(r.paid_amount || 0);
      const outstandingAmount = Math.max(0, fromSatang(toSatang(salesGrandTotal) - toSatang(receivedAmount)));
      allRows.push({
        rowKey: `inv-${r.invoice_id}`,
        sourceType: 'invoice',
        transactionId: null,
        refCode: '',
        invoiceId: Number(r.invoice_id),
        invoiceNumber: String(r.invoice_number),
        invoiceStatus: String(r.invoice_status),
        date: String(r.issue_date),
        customerId: Number(r.customer_id),
        customerName: String(r.customer_name),
        poNumber: String(r.po_number || ''),
        description: String(r.item_desc || ''),
        payers: '',
        purchaseExpenseNet: 0,
        inputVat: 0,
        eligibleInputVat: 0,
        totalExpenseGross: 0,
        salesBeforeVat,
        outputVat,
        salesGrandTotal,
        grossProfit: salesBeforeVat,
        profitMargin: salesBeforeVat > 0 ? 100 : null,
        deliveryStatus: 'delivered',
        paymentStatus: String(r.invoice_payment_status || 'unpaid'),
        receivedAmount,
        outstandingAmount,
        remark: String(r.notes || ''),
      });
    }

    allRows.sort((a, b) => a.date.localeCompare(b.date) || a.rowKey.localeCompare(b.rowKey));

    const filtered = allRows.filter((row) => {
      if (query.customerId && Number(query.customerId) !== row.customerId) return false;
      if (query.payer && query.payer.trim()) {
        const payers = row.payers.split(',').map((s) => s.trim());
        if (!payers.includes(query.payer.trim())) return false;
      }
      if (query.paymentStatus && query.paymentStatus !== 'all' && row.paymentStatus !== query.paymentStatus) {
        return false;
      }
      if (query.deliveryStatus && query.deliveryStatus !== 'all' && row.deliveryStatus !== query.deliveryStatus) {
        return false;
      }
      return true;
    });

    const sumSatang = (pick: (r: MonthlyReportRow) => number) =>
      fromSatang(filtered.reduce((acc, row) => acc + toSatang(pick(row)), 0));

    const salesBeforeVat = sumSatang((r) => r.salesBeforeVat);
    const outputVat = sumSatang((r) => r.outputVat);
    const salesGrandTotal = sumSatang((r) => r.salesGrandTotal);
    const totalExpenseNet = sumSatang((r) => r.purchaseExpenseNet);
    const inputVat = sumSatang((r) => r.inputVat);
    const eligibleInputVat = sumSatang((r) => r.eligibleInputVat);
    const totalExpenseGross = sumSatang((r) => r.totalExpenseGross);
    const grossProfit = fromSatang(toSatang(salesBeforeVat) - toSatang(totalExpenseGross));
    const profitMargin = salesBeforeVat > 0 ? round2((grossProfit / salesBeforeVat) * 100) : null;
    const netVat = fromSatang(toSatang(outputVat) - toSatang(eligibleInputVat));
    const totalReceived = sumSatang((r) => r.receivedAmount);
    const totalOutstanding = sumSatang((r) => r.outstandingAmount);

    const cashRow = await this.dbService.queryOne<{ received_in_month: number }>(
      `SELECT COALESCE(SUM(grand_total), 0) AS received_in_month
       FROM bills
       WHERE status = 'issued' AND payment_date LIKE $1`,
      [monthPrefix],
    );

    const payerRows = await this.dbService.query<{ payer_name: string }>(
      `SELECT DISTINCT TRIM(payer_name) AS payer_name
       FROM purchase_expenses
       WHERE TRIM(payer_name) != ''
       ORDER BY payer_name ASC`,
    );

    return {
      month,
      rows: filtered,
      payers: payerRows.map((p) => p.payer_name),
      summary: {
        rowCount: filtered.length,
        salesBeforeVat,
        outputVat,
        salesGrandTotal,
        totalExpenseNet,
        inputVat,
        eligibleInputVat,
        totalExpenseGross,
        grossProfit,
        profitMargin,
        netVat,
        totalReceived,
        totalOutstanding,
        receivedInMonth: Number(cashRow?.received_in_month ?? 0),
      },
    };
  }

  async getMonthlyTrend(endMonthRaw?: string, months = 6) {
    const endMonth = this.normalizeMonth(endMonthRaw);
    const points: Array<{
      month: string;
      label: string;
      salesBeforeVat: number;
      totalExpenseGross: number;
      grossProfit: number;
      netVat: number;
      receivedInMonth: number;
    }> = [];

    for (let i = months - 1; i >= 0; i--) {
      const m = addMonthsYm(endMonth, -i);
      const report = await this.getMonthlyReport({ month: m });
      points.push({
        month: m,
        label: m,
        salesBeforeVat: report.summary.salesBeforeVat,
        totalExpenseGross: report.summary.totalExpenseGross,
        grossProfit: report.summary.grossProfit,
        netVat: report.summary.netVat,
        receivedInMonth: report.summary.receivedInMonth,
      });
    }
    return points;
  }

  async exportMonthlyExcel(query: Record<string, string>): Promise<Buffer> {
    const report = await this.getMonthlyReport(query);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`Monthly-${report.month}`);

    sheet.addRow([`สรุปกำไรและภาษีประจำเดือน ${report.month}`]);
    sheet.addRow([]);
    const headerRow = sheet.addRow([
      'วันที่',
      'เลขอ้างอิงซื้อ-ขาย',
      'ลูกค้า',
      'รายละเอียดสินค้า',
      'ผู้จ่ายเงิน',
      'PR/PO No.',
      'เลขใบแจ้งหนี้',
      'ต้นทุนก่อน VAT',
      'VAT ซื้อ',
      'ต้นทุนรวมจ่ายจริง',
      'ยอดขายก่อน VAT',
      'VAT ขาย',
      'กำไรขั้นต้น',
      'Margin (%)',
      'สถานะจัดส่ง',
      'สถานะชำระเงิน',
      'รับเงินแล้ว',
      'ค้างรับ',
      'หมายเหตุ',
    ]);
    headerRow.font = { bold: true };

    for (const r of report.rows) {
      sheet.addRow([
        r.date,
        r.refCode || '—',
        r.customerName,
        r.description,
        r.payers || '—',
        r.poNumber || '—',
        r.invoiceNumber || 'ยังไม่เปิดบิล',
        r.purchaseExpenseNet,
        r.inputVat,
        r.totalExpenseGross,
        r.salesBeforeVat,
        r.outputVat,
        r.grossProfit,
        r.profitMargin !== null ? `${r.profitMargin}%` : 'N/A',
        r.deliveryStatus,
        r.paymentStatus,
        r.receivedAmount,
        r.outstandingAmount,
        r.remark,
      ]);
    }

    const totalRow = sheet.addRow([
      'รวมทั้งหมด',
      `${report.summary.rowCount} รายการ`,
      '',
      '',
      '',
      '',
      '',
      report.summary.totalExpenseNet,
      report.summary.inputVat,
      report.summary.totalExpenseGross,
      report.summary.salesBeforeVat,
      report.summary.outputVat,
      report.summary.grossProfit,
      report.summary.profitMargin !== null ? `${report.summary.profitMargin}%` : 'N/A',
      '',
      '',
      report.summary.totalReceived,
      report.summary.totalOutstanding,
      `VAT สุทธิ: ${fmtMoney(report.summary.netVat)}`,
    ]);
    totalRow.font = { bold: true };

    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
  }

  async exportMonthlyPdf(query: Record<string, string>): Promise<Buffer> {
    const report = await this.getMonthlyReport(query);
    const company = await this.dbService.queryOne('SELECT name_th FROM companies ORDER BY id ASC LIMIT 1');
    const companyName = String(company?.name_th || 'ร้าน ทวีศักดิ๋ ฮาร์ทแวร์');

    const rowsHtml = report.rows
      .map(
        (r) => `<tr>
          <td>${escHtml(r.date)}</td>
          <td>${escHtml(r.customerName)}<br><small style="color:#64748b">${escHtml(r.poNumber)}</small></td>
          <td>${escHtml(r.description)}</td>
          <td>${escHtml(r.payers || '—')}</td>
          <td>${escHtml(r.invoiceNumber || 'ยังไม่เปิดบิล')}</td>
          <td class="num">${fmtMoney(r.totalExpenseGross)}</td>
          <td class="num">${fmtMoney(r.inputVat)}</td>
          <td class="num">${fmtMoney(r.salesBeforeVat)}</td>
          <td class="num">${fmtMoney(r.outputVat)}</td>
          <td class="num" style="font-weight:700;color:${r.grossProfit >= 0 ? '#059669' : '#dc2626'}">${fmtMoney(r.grossProfit)}</td>
          <td class="num">${r.profitMargin !== null ? `${r.profitMargin}%` : 'N/A'}</td>
          <td class="num">${fmtMoney(r.receivedAmount)}</td>
          <td class="num">${fmtMoney(r.outstandingAmount)}</td>
        </tr>`,
      )
      .join('');

    const html = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: 'Noto Sans Thai', 'Leelawadee UI', Tahoma, Arial, sans-serif; font-size: 11px; color: #111827; margin: 0; }
  h1 { font-size: 16px; margin: 0 0 2px; }
  .sub { font-size: 11px; color: #64748b; margin-bottom: 10px; }
  .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 12px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
  .kpi .lbl { font-size: 10px; color: #64748b; }
  .kpi .val { font-size: 14px; font-weight: 700; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; font-size: 10.5px; white-space: nowrap; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tfoot td { font-weight: 700; background: #f8fafc; }
</style>
</head>
<body>
  <h1>${escHtml(companyName)} — รายงานสรุปกำไรและภาษีประจำเดือน ${escHtml(report.month)}</h1>
  <div class="sub">เกณฑ์วันที่ออกใบแจ้งหนี้ (รายการที่ยังไม่เปิดบิลใช้วันที่บันทึกรายการ) · สูตรกำไร: ยอดขายก่อน VAT − ต้นทุนจ่ายจริงรวม VAT</div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">ยอดขายก่อน VAT</div><div class="val">฿${fmtMoney(report.summary.salesBeforeVat)}</div></div>
    <div class="kpi"><div class="lbl">ต้นทุนจ่ายจริงรวม</div><div class="val">฿${fmtMoney(report.summary.totalExpenseGross)}</div></div>
    <div class="kpi"><div class="lbl">กำไรขั้นต้น (${report.summary.profitMargin !== null ? report.summary.profitMargin + '%' : 'N/A'})</div><div class="val" style="color:${report.summary.grossProfit >= 0 ? '#059669' : '#dc2626'}">฿${fmtMoney(report.summary.grossProfit)}</div></div>
    <div class="kpi"><div class="lbl">VAT สุทธิ (ขาย ${fmtMoney(report.summary.outputVat)} − ซื้อ ${fmtMoney(report.summary.eligibleInputVat)})</div><div class="val">฿${fmtMoney(report.summary.netVat)}</div></div>
    <div class="kpi"><div class="lbl">รับเงินจริงในเดือน</div><div class="val">฿${fmtMoney(report.summary.receivedInMonth)}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>วันที่</th>
        <th>ลูกค้า / PO</th>
        <th>รายการ</th>
        <th>ผู้จ่าย</th>
        <th>เลขใบแจ้งหนี้</th>
        <th class="num">ต้นทุนรวม</th>
        <th class="num">VAT ซื้อ</th>
        <th class="num">ขายก่อน VAT</th>
        <th class="num">VAT ขาย</th>
        <th class="num">กำไรขั้นต้น</th>
        <th class="num">Margin</th>
        <th class="num">รับแล้ว</th>
        <th class="num">ค้างรับ</th>
      </tr>
    </thead>
    <tbody>${rowsHtml || '<tr><td colspan="13" style="text-align:center;">ไม่มีข้อมูลในเดือนที่เลือก</td></tr>'}</tbody>
    <tfoot>
      <tr>
        <td colspan="5">รวม (${report.summary.rowCount} รายการ)</td>
        <td class="num">${fmtMoney(report.summary.totalExpenseGross)}</td>
        <td class="num">${fmtMoney(report.summary.inputVat)}</td>
        <td class="num">${fmtMoney(report.summary.salesBeforeVat)}</td>
        <td class="num">${fmtMoney(report.summary.outputVat)}</td>
        <td class="num">${fmtMoney(report.summary.grossProfit)}</td>
        <td class="num">${report.summary.profitMargin !== null ? `${report.summary.profitMargin}%` : 'N/A'}</td>
        <td class="num">${fmtMoney(report.summary.totalReceived)}</td>
        <td class="num">${fmtMoney(report.summary.totalOutstanding)}</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;

    return this.pdfRenderer.renderHtmlToPdfBuffer(html);
  }
}
