import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface CompanySnapshot {
  name_th: string;
  name_en: string;
  address: string;
  tax_id: string;
  branch: string;
  tel: string;
  email: string;
  logo_data_url?: string;
  signature_data_url?: string;
}

export interface CustomerSnapshot {
  name: string;
  address: string;
  tax_id: string;
  branch_type: 'head_office' | 'branch';
  branch_code?: string;
}

export type InvoiceCopyMode = 'all' | 'original' | 'copy1' | 'copy2';
export type BillCopyMode = 'all' | 'original' | 'copy1';

export interface InvoiceRenderData {
  number: string;
  issue_date: string;
  po_number?: string;
  subtotal: number;
  vat_rate: number;
  vat_amount: number;
  grand_total: number;
  wht_rate: number;
  wht_amount: number;
  net_total: number;
  amount_in_words_th: string;
  notes?: string;
  company: CompanySnapshot;
  customer: CustomerSnapshot;
  items: Array<{
    line_no: number;
    description: string;
    qty: number;
    unit: string;
    unit_price: number;
    discount?: number;
    amount: number;
  }>;
}

export interface BillRenderData {
  number: string;
  issue_date: string;
  payment_date: string;
  subtotal: number;
  vat_rate: number;
  vat_amount: number;
  grand_total: number;
  wht_amount: number;
  net_received_amount: number;
  amount_in_words_th: string;
  payment_method: 'cash' | 'transfer' | 'cheque';
  cash_amount: number;
  transfer_amount: number;
  cheque_bank?: string;
  cheque_number?: string;
  cheque_date?: string;
  cheque_amount: number;
  notes?: string;
  company: CompanySnapshot;
  customer: CustomerSnapshot;
  items: Array<{
    line_no: number;
    description: string;
    invoice_number?: string;
    invoice_date?: string;
    amount: number;
  }>;
}

export function billPdfName(billNumber: string, items: ReadonlyArray<{ invoice_number?: string }>): string {
  const invoiceNumber = items.find((item) => item.invoice_number?.trim())?.invoice_number?.trim();
  return `Bill_${invoiceNumber || billNumber}`;
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(n: number): string {
  return Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtQty(n: number): string {
  const num = Number(n || 0);
  return Number.isInteger(num)
    ? num.toLocaleString('en-US')
    : num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtThaiDate(isoOrDate: string): string {
  if (!isoOrDate) return '';
  const m = isoOrDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoOrDate;
  return `${Number(m[3])}/${Number(m[2])}/${Number(m[1])}`;
}

function fmtTaxId(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 13) {
    return `${digits[0]} ${digits.slice(1, 5)} ${digits.slice(5, 10)} ${digits.slice(10, 12)} ${digits[12]}`;
  }
  return String(raw ?? '');
}

function splitAddressTwoLines(addr: string): [string, string] {
  const clean = String(addr ?? '').trim();
  if (!clean) return ['', ''];
  const explicit = clean.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (explicit.length >= 2) {
    return [explicit[0], explicit.slice(1).join(' ')];
  }
  const kwIdx = clean.search(/\s+(แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.|จังหวัด|จ\.|กทม)/);
  if (kwIdx > 12) {
    return [clean.slice(0, kwIdx).trim(), clean.slice(kwIdx).trim()];
  }
  if (clean.length > 48) {
    const mid = clean.lastIndexOf(' ', 48);
    if (mid > 15) return [clean.slice(0, mid).trim(), clean.slice(mid).trim()];
  }
  return [clean, ''];
}

@Injectable()
export class PdfRendererService {
  private readonly storageDir = path.resolve(process.cwd(), 'storage', 'pdfs');

  constructor() {
    fs.mkdirSync(this.storageDir, { recursive: true });
  }

  private findBrowserExecutable(): string {
    const candidates = [
      process.env.PDF_BROWSER_PATH,
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      '/usr/bin/chromium',
      '/usr/bin/google-chrome',
    ].filter(Boolean) as string[];

    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    throw new InternalServerErrorException('ไม่พบเบราว์เซอร์ (Edge/Chrome) สำหรับสร้างไฟล์ PDF');
  }

  async renderHtmlToPdfBuffer(html: string): Promise<Buffer> {
    const browserPath = this.findBrowserExecutable();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taweesak-pdf-'));
    const htmlFile = path.join(tmpDir, 'doc.html');
    const pdfFile = path.join(tmpDir, 'doc.pdf');

    try {
      fs.writeFileSync(htmlFile, html, 'utf8');
      await execFileAsync(
        browserPath,
        [
          '--headless',
          '--disable-gpu',
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--no-pdf-header-footer',
          `--print-to-pdf=${pdfFile}`,
          htmlFile,
        ],
        { timeout: 30000 },
      );
      if (!fs.existsSync(pdfFile)) {
        throw new Error('PDF output file was not generated');
      }
      return fs.readFileSync(pdfFile);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  saveImmutablePdf(relativeName: string, buffer: Buffer): string {
    const fullPath = path.join(this.storageDir, relativeName);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);
    return relativeName;
  }

  readStoredPdf(relativeName: string): Buffer | null {
    if (!relativeName) return null;
    const fullPath = path.resolve(this.storageDir, relativeName);
    if (!fullPath.startsWith(this.storageDir) || !fs.existsSync(fullPath)) {
      return null;
    }
    return fs.readFileSync(fullPath);
  }

  deleteStoredPdf(relativeName: string): void {
    if (!relativeName) return;
    const fullPath = path.resolve(this.storageDir, relativeName);
    if (!fullPath.startsWith(this.storageDir) || !fs.existsSync(fullPath)) {
      return;
    }
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup errors on delete
    }
  }

  buildInvoiceHtml(data: InvoiceRenderData, copyMode: InvoiceCopyMode = 'all'): string {
    const variants =
      copyMode === 'original'
        ? [
            {
              titleTh: 'ใบแจ้งหนี้ / วางบิล',
              titleEn: 'INVOICE / DELIVERY ORDER',
              copyFor: 'สำหรับลูกค้า',
              itemHeader: 'รายการ',
              accent: '#7B1E1A',
            },
          ]
        : [
            {
              titleTh: 'ใบแจ้งหนี้ / วางบิล',
              titleEn: 'INVOICE / DELIVERY ORDER',
              copyFor: 'สำหรับลูกค้า',
              itemHeader: 'รายการ',
              accent: '#7B1E1A',
            },
            {
              titleTh: 'สำเนาใบแจ้งหนี้ / วางบิล',
              titleEn: 'COPY INVOICE / DELIVERY ORDER',
              copyFor: 'สำหรับบริษัท',
              itemHeader: 'รายการ',
              accent: '#D35400',
            },
            {
              titleTh: 'สำเนาใบแจ้งหนี้ / วางบิล',
              titleEn: 'COPY INVOICE / DELIVERY ORDER',
              copyFor: 'สำหรับบริษัท',
              itemHeader: 'รายละเอียด',
              accent: '#155E63',
            },
          ];

    const selected = copyMode === 'copy1' ? variants.slice(1, 2) : copyMode === 'copy2' ? variants.slice(2) : variants;
    const pagesHtml = selected.map((variant) => this.renderInvoicePage(data, variant)).join('\n');
    return this.wrapDocumentHtml(data.number, pagesHtml);
  }

  buildBillHtml(data: BillRenderData, copyMode: BillCopyMode = 'all'): string {
    const variants =
      copyMode === 'original'
        ? [
            {
              badge: 'ต้นฉบับ / ORIGINAL',
              copyFor: 'สำหรับลูกค้า',
              accent: '#4B2354',
            },
          ]
        : [
            {
              badge: 'ต้นฉบับ / ORIGINAL',
              copyFor: 'สำหรับลูกค้า',
              accent: '#4B2354',
            },
            {
              badge: 'สำเนา / COPY',
              copyFor: 'สำหรับบัญชี',
              accent: '#00703C',
            },
          ];

    const selected = copyMode === 'copy1' ? variants.slice(1) : variants;
    const pagesHtml = selected.map((variant) => this.renderBillPage(data, variant)).join('\n');
    return this.wrapDocumentHtml(billPdfName(data.number, data.items), pagesHtml);
  }

  private renderInvoicePage(
    data: InvoiceRenderData,
    variant: { titleTh: string; titleEn: string; copyFor: string; itemHeader: string; accent: string },
  ): string {
    const rowsPerPage = 20;
    const chunks: InvoiceRenderData['items'][] = [];
    const items = data.items.length > 0 ? data.items : [];
    for (let i = 0; i < Math.max(1, items.length); i += rowsPerPage) {
      chunks.push(items.slice(i, i + rowsPerPage));
    }

    const [addr1, addr2] = splitAddressTwoLines(data.customer.address);

    return chunks
      .map((chunk, pageIdx) => {
        const isLast = pageIdx === chunks.length - 1;
        const blankCount = Math.max(0, rowsPerPage - chunk.length);
        const rowsHtml = [
          ...chunk.map(
            (item) => `
            <tr>
              <td class="c-center">${item.line_no}</td>
              <td class="c-left">${esc(item.description)}</td>
              <td class="c-center">${fmtQty(item.qty)}</td>
              <td class="c-right">${fmtMoney(item.unit_price)}</td>
              <td class="c-right">${fmtMoney(item.amount)}</td>
            </tr>`,
          ),
          ...Array.from({ length: blankCount }, () => `
            <tr class="blank-row">
              <td>&nbsp;</td><td></td><td></td><td></td><td></td>
            </tr>`),
        ].join('');

        const noteLines = (data.notes || '')
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0)
          .map((l) => `<div class="note-line">${esc(l)}</div>`)
          .join('');

        const isHeadOffice = data.customer.branch_type !== 'branch';
        const whtPctLabel = data.wht_rate > 0 ? `${data.wht_rate}%` : '';

        return `
        <section class="a4-sheet" style="--doc-accent: ${variant.accent}">
          <header class="doc-header">
            <div class="header-left">
              ${data.company.logo_data_url ? `<img class="company-logo" src="${data.company.logo_data_url}" alt="Logo" />` : ''}
            </div>
            <div class="header-center">
              <div class="company-name-th">${esc(data.company.name_th)}</div>
              <div class="company-name-en">${esc(data.company.name_en)}</div>
              <div class="company-meta">${esc(data.company.address)}</div>
              <div class="company-meta">เลขประจำตัวผู้เสียภาษี ${esc(data.company.tax_id)}</div>
              <div class="company-meta">Tel : ${esc(data.company.tel)},  Email :  ${esc(data.company.email)}</div>
            </div>
            <div class="header-right">
              <div class="non-tax-pill">(ไม่ใช่ใบกำกับภาษี)</div>
              <div class="copy-for">${esc(variant.copyFor)}</div>
              ${data.po_number ? `<div class="po-line">Po Number : ${esc(data.po_number)}</div>` : ''}
              ${chunks.length > 1 ? `<div class="page-ind">หน้า ${pageIdx + 1}/${chunks.length}</div>` : ''}
            </div>
          </header>

          <div class="doc-title-wrap">
            <div class="doc-title-box diag-inv">
              <div class="doc-title-th">${esc(variant.titleTh)}</div>
              <div class="doc-title-en">${esc(variant.titleEn)}</div>
            </div>
          </div>

          <div class="meta-grid">
            <div class="customer-box">
              <div class="meta-row">
                <span class="meta-lbl">นามลูกค้า</span>
                <span class="meta-val dotted">${esc(data.customer.name)}</span>
              </div>
              <div class="meta-row">
                <span class="meta-lbl">ที่อยู่</span>
                <span class="meta-val dotted">${esc(addr1)}</span>
              </div>
              <div class="meta-row">
                <span class="meta-lbl"></span>
                <span class="meta-val dotted">${esc(addr2)}&nbsp;</span>
              </div>
              <div class="meta-row tax-row">
                <span class="meta-lbl-wide">เลขประจำตัวผู้เสียภาษี</span>
                <span class="meta-val dotted tax-id">${esc(fmtTaxId(data.customer.tax_id))}</span>
                <span class="branch-check"><span class="chk">${isHeadOffice ? 'X' : ''}</span> สำนักงานใหญ่</span>
                <span class="branch-check"><span class="chk">${!isHeadOffice ? 'X' : ''}</span> สาขาที่ <span class="branch-code">${esc(data.customer.branch_code || '')}</span></span>
              </div>
            </div>
            <div class="doc-num-box">
              <div class="meta-row"><span class="doc-lbl">เลขที่</span><span class="doc-val">${esc(data.number)}</span></div>
              <div class="meta-row"><span class="doc-lbl">วันที่</span><span class="doc-val">${esc(fmtThaiDate(data.issue_date))}</span></div>
            </div>
          </div>

          <table class="items-table">
            <thead>
              <tr>
                <th style="width: 8%;">ลำดับ</th>
                <th style="width: 50%;">${esc(variant.itemHeader)}</th>
                <th style="width: 11%;">จำนวน</th>
                <th style="width: 15%;">ราคา/หน่วย</th>
                <th style="width: 16%;">จำนวนเงิน</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div class="inv-summary-grid">
            <div class="inv-summary-left">
              <div class="notes-box">
                <div class="notes-title">หมายเหตุ :</div>
                <div class="notes-body">${noteLines}</div>
              </div>
              <div class="bahttext-box">
                <span class="baht-lbl">ตัวอักษร.</span>
                <span class="baht-val">${isLast ? `(${esc(data.amount_in_words_th)})` : ''}</span>
              </div>
            </div>
            <div class="inv-summary-right">
              <div class="sum-row"><span>รวมเงิน</span><span class="pct"></span><span class="amt">${isLast ? fmtMoney(data.subtotal) : ''}</span></div>
              <div class="sum-row"><span>ภาษีมูลค่าเพิ่ม</span><span class="pct">${data.vat_rate > 0 ? `${data.vat_rate}%` : ''}</span><span class="amt">${isLast ? fmtMoney(data.vat_amount) : ''}</span></div>
              <div class="sum-row"><span>รวมเงินทั้งสิ้น</span><span class="pct"></span><span class="amt">${isLast ? fmtMoney(data.grand_total) : ''}</span></div>
              <div class="sum-row"><span>หัก ณ ที่จ่าย</span><span class="pct">${whtPctLabel}</span><span class="amt">${isLast && data.wht_amount > 0 ? fmtMoney(data.wht_amount) : ''}</span></div>
              <div class="sum-row total-row"><span>จำนวนเงินทั้งสิ้น</span><span class="pct"></span><span class="amt">${isLast ? fmtMoney(data.net_total) : ''}</span></div>
            </div>
          </div>

          <footer class="sig-grid inv-sig">
            <div class="sig-box receiver-box">
              <div class="sig-caption">ได้รับสินค้าตามรายการข้างบนไว้เรียบร้อยแล้ว</div>
              <div class="sig-pair">
                <div class="sig-col">
                  <div class="sig-line"></div>
                  <div>ผู้รับสินค้า</div>
                  <div class="sig-date">วันที่ <span class="date-line"></span></div>
                </div>
                <div class="sig-col">
                  <div class="sig-line sender-sig-line">
                    ${data.company.signature_data_url ? `<img class="sig-img" src="${esc(data.company.signature_data_url)}" alt="ลายเซ็นผู้ส่งสินค้า" />` : ''}
                  </div>
                  <div>ผู้ส่งสินค้า</div>
                  <div class="sig-date">วันที่ <span class="date-line"></span></div>
                </div>
              </div>
            </div>
            <div class="sig-box auth-box">
              <div class="sig-caption">ในนาม ${esc(data.company.name_th)}</div>
              <div class="sig-img-wrap">
                ${data.company.signature_data_url ? `<img class="sig-img" src="${data.company.signature_data_url}" alt="Signature" />` : ''}
              </div>
              <div class="sig-auth-line">ผู้มีอำนาจลงนาม</div>
            </div>
          </footer>
        </section>`;
      })
      .join('\n');
  }

  private renderBillPage(
    data: BillRenderData,
    variant: { badge: string; copyFor: string; accent: string },
  ): string {
    const rowsPerPage = 17;
    const chunks: BillRenderData['items'][] = [];
    const items = data.items.length > 0 ? data.items : [];
    for (let i = 0; i < Math.max(1, items.length); i += rowsPerPage) {
      chunks.push(items.slice(i, i + rowsPerPage));
    }

    const [addr1, addr2] = splitAddressTwoLines(data.customer.address);

    return chunks
      .map((chunk, pageIdx) => {
        const isLast = pageIdx === chunks.length - 1;
        const blankCount = Math.max(0, rowsPerPage - chunk.length);
        const rowsHtml = [
          ...chunk.map(
            (item) => `
            <tr>
              <td class="c-center">${item.line_no}</td>
              <td class="c-left">${esc(item.description)}</td>
              <td class="c-center">${esc(item.invoice_number || '')}</td>
              <td class="c-center">${esc(fmtThaiDate(item.invoice_date || ''))}</td>
              <td class="c-right">${fmtMoney(item.amount)}</td>
            </tr>`,
          ),
          ...Array.from({ length: blankCount }, () => `
            <tr class="blank-row">
              <td>&nbsp;</td><td></td><td></td><td></td><td></td>
            </tr>`),
        ].join('');

        const isHeadOffice = data.customer.branch_type !== 'branch';
        const isCash = data.payment_method === 'cash';
        const isTransfer = data.payment_method === 'transfer';
        const isCheque = data.payment_method === 'cheque';
        const billNoteLines = (data.notes || '')
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0)
          .map((l) => `<div class="note-line">${esc(l)}</div>`)
          .join('');

        return `
        <section class="a4-sheet" style="--doc-accent: ${variant.accent}">
          <header class="doc-header">
            <div class="header-left">
              ${data.company.logo_data_url ? `<img class="company-logo" src="${data.company.logo_data_url}" alt="Logo" />` : ''}
            </div>
            <div class="header-center">
              <div class="company-name-th">${esc(data.company.name_th)}</div>
              <div class="company-name-en">${esc(data.company.name_en)}</div>
              <div class="company-meta">${esc(data.company.address)}</div>
              <div class="company-meta">เลขประจำตัวผู้เสียภาษี ${esc(data.company.tax_id)}</div>
              <div class="company-meta">Tel : ${esc(data.company.tel)},  Email :  ${esc(data.company.email)}</div>
            </div>
            <div class="header-right">
              <div class="copy-badge">${esc(variant.badge)}</div>
              <div class="copy-for">${esc(variant.copyFor)}</div>
              ${chunks.length > 1 ? `<div class="page-ind">หน้า ${pageIdx + 1}/${chunks.length}</div>` : ''}
            </div>
          </header>

          <div class="doc-title-wrap">
            <div class="doc-title-box diag-bill">
              <div class="doc-title-th">ใบเสร็จรับเงิน / ใบกำกับภาษี</div>
              <div class="doc-title-en">RECEIPT / TAX INVOICE</div>
            </div>
          </div>

          <div class="meta-grid">
            <div class="customer-box">
              <div class="meta-row">
                <span class="meta-lbl">นามลูกค้า</span>
                <span class="meta-val dotted">${esc(data.customer.name)}</span>
              </div>
              <div class="meta-row">
                <span class="meta-lbl">ที่อยู่</span>
                <span class="meta-val dotted">${esc(addr1)}</span>
              </div>
              <div class="meta-row">
                <span class="meta-lbl"></span>
                <span class="meta-val dotted">${esc(addr2)}&nbsp;</span>
              </div>
              <div class="meta-row tax-row">
                <span class="meta-lbl-wide">เลขประจำตัวผู้เสียภาษี</span>
                <span class="meta-val dotted tax-id">${esc(fmtTaxId(data.customer.tax_id))}</span>
                <span class="branch-check"><span class="chk">${isHeadOffice ? 'X' : ''}</span> สำนักงานใหญ่</span>
                <span class="branch-check"><span class="chk">${!isHeadOffice ? 'X' : ''}</span> สาขาที่ <span class="branch-code">${esc(data.customer.branch_code || '')}</span></span>
              </div>
            </div>
            <div class="doc-num-box">
              <div class="meta-row"><span class="doc-lbl">เลขที่</span><span class="doc-val">${esc(data.number)}</span></div>
              <div class="meta-row"><span class="doc-lbl">วันที่</span><span class="doc-val">${esc(fmtThaiDate(data.issue_date))}</span></div>
            </div>
          </div>

          <table class="items-table">
            <thead>
              <tr>
                <th style="width: 8%;">ลำดับ</th>
                <th style="width: 44%;">รายการ</th>
                <th style="width: 17%;">เลขที่ใบแจ้งหนี้</th>
                <th style="width: 15%;">วันที่ใบแจ้งหนี้</th>
                <th style="width: 16%;">จำนวนเงิน</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div class="bill-lower-grid">
            <div class="bill-lower-left">
              <div class="bill-baht-box">
                <span class="baht-lbl">ตัวอักษร.</span>
                <span class="baht-val">${isLast ? `(${esc(data.amount_in_words_th)})` : ''}</span>
              </div>
              <div class="payment-methods-box">
                <div class="pm-row">
                  <span class="chk">${isCash ? 'X' : ''}</span>
                  <span class="pm-lbl">เงินสด</span>
                  <span class="pm-line amt-line">${isCash ? fmtMoney(data.cash_amount || data.net_received_amount) : ''}</span>
                  <span>บาท</span>
                </div>
                <div class="pm-row">
                  <span class="chk">${isTransfer ? 'X' : ''}</span>
                  <span class="pm-lbl">เงินโอน</span>
                  <span class="pm-line amt-line">${isTransfer ? fmtMoney(data.transfer_amount || data.net_received_amount) : ''}</span>
                  <span>บาท</span>
                </div>
                <div class="pm-row">
                  <span class="chk">${isCheque ? 'X' : ''}</span>
                  <span class="pm-lbl">เช็คธนาคาร</span>
                  <span class="pm-line bank-line">${isCheque ? esc(data.cheque_bank || '') : ''}</span>
                  <span>เลขที่</span>
                  <span class="pm-line chq-line">${isCheque ? esc(data.cheque_number || '') : ''}</span>
                </div>
                <div class="pm-row pm-subrow">
                  <span>ลงวันที่</span>
                  <span class="pm-line date-sub">${isCheque ? esc(fmtThaiDate(data.cheque_date || '')) : ''}</span>
                  <span>จำนวนเงิน</span>
                  <span class="pm-line amt-line">${isCheque ? fmtMoney(data.cheque_amount || data.net_received_amount) : ''}</span>
                  <span>บาท</span>
                </div>
              </div>
            </div>

            <div class="bill-lower-right">
              <div class="bill-totals-box">
                <div class="bill-sum-labels">
                  <div>รวมเงิน</div>
                  <div>ภาษีมูลค่าเพิ่ม ${data.vat_rate > 0 ? `${data.vat_rate}%` : ''}</div>
                  <div class="bold-lbl">จำนวนเงินทั้งสิ้น</div>
                </div>
                <div class="bill-sum-vals">
                  <div>${isLast ? fmtMoney(data.subtotal) : ''}</div>
                  <div>${isLast ? fmtMoney(data.vat_amount) : ''}</div>
                  <div class="bold-val">${isLast ? fmtMoney(data.grand_total) : ''}</div>
                </div>
              </div>
            </div>
          </div>

          ${
            billNoteLines
              ? `<div class="bill-notes-box">
                   <div class="notes-title">หมายเหตุ / เงื่อนไข :</div>
                   <div class="notes-body">${billNoteLines}</div>
                 </div>`
              : ''
          }

          <footer class="sig-grid bill-sig">
            <div class="sig-box bill-sig-box">
              <div class="sig-line"></div>
              <div>ผู้รับเงิน</div>
              <div class="sig-date">ลงวันที่ <span class="date-line"></span></div>
            </div>
            <div class="sig-box bill-sig-box">
              <div class="sig-line"></div>
              <div>ผู้รับใบเสร็จ</div>
              <div class="sig-date">ลงวันที่ <span class="date-line"></span></div>
            </div>
            <div class="sig-box auth-box">
              <div class="sig-caption">${esc(data.company.name_th)}</div>
              <div class="sig-img-wrap">
                ${data.company.signature_data_url ? `<img class="sig-img" src="${data.company.signature_data_url}" alt="Signature" />` : ''}
              </div>
              <div class="sig-auth-line">ผู้มีอำนาจลงนาม</div>
            </div>
          </footer>
        </section>`;
      })
      .join('\n');
  }

  private wrapDocumentHtml(title: string, bodyHtml: string): string {
    return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: A4 portrait; margin: 7mm; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111827;
    font-family: "Leelawadee UI", "Noto Sans Thai", "Sarabun", "Tahoma", sans-serif;
    font-size: 11px;
    line-height: 1.3;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .a4-sheet {
    width: 196mm;
    height: 281mm;
    margin: 0 auto;
    padding: 3mm 4mm;
    background: #ffffff;
    display: flex;
    flex-direction: column;
    page-break-after: always;
    overflow: hidden;
  }
  .a4-sheet:last-child { page-break-after: auto; }

  .doc-header {
    display: grid;
    grid-template-columns: 38mm 1fr 44mm;
    gap: 8px;
    align-items: start;
  }
  .company-logo { max-width: 36mm; max-height: 24mm; object-fit: contain; }
  .company-name-th { font-size: 18px; font-weight: 700; line-height: 1.15; }
  .company-name-en { font-size: 17px; font-weight: 700; letter-spacing: 0.3px; line-height: 1.15; margin-bottom: 2px; }
  .company-meta { font-size: 9.5px; color: #111827; line-height: 1.35; }
  .header-right { text-align: center; font-size: 9.5px; }
  .non-tax-pill, .copy-badge {
    border: 1.5px solid var(--doc-accent);
    border-radius: 6px;
    padding: 4px 10px;
    font-weight: 600;
    display: inline-block;
    min-width: 34mm;
    margin-bottom: 6px;
  }
  .copy-for { font-weight: 600; margin-bottom: 2px; }
  .po-line { font-size: 9.5px; }
  .page-ind { font-size: 8.5px; color: #6b7280; margin-top: 2px; }

  .doc-title-wrap { display: flex; justify-content: center; margin: 4px 0 6px; }
  .doc-title-box {
    border: 2px solid var(--doc-accent);
    padding: 5px 24px;
    text-align: center;
    min-width: 72mm;
  }
  .diag-inv { border-radius: 0 12px 0 12px; }
  .diag-bill { border-radius: 12px 0 12px 0; }
  .doc-title-th { font-size: 15px; font-weight: 700; line-height: 1.2; }
  .doc-title-en { font-size: 12px; font-weight: 700; line-height: 1.2; }

  .meta-grid {
    display: grid;
    grid-template-columns: 1fr 48mm;
    gap: 10px;
    margin-bottom: 6px;
    font-size: 10.5px;
  }
  .meta-row { display: flex; gap: 6px; margin-bottom: 3px; align-items: baseline; }
  .meta-lbl { width: 16mm; flex-shrink: 0; }
  .meta-lbl-wide { width: 32mm; flex-shrink: 0; }
  .meta-val { flex: 1; min-height: 14px; }
  .meta-val.dotted { border-bottom: 1px dashed #9ca3af; padding-bottom: 1px; }
  .tax-row { align-items: center; gap: 6px; margin-top: 2px; }
  .tax-id { min-width: 34mm; flex: 0 0 auto; text-align: center; }
  .branch-check { display: inline-flex; align-items: center; gap: 5px; margin-left: 4px; }
  .chk {
    width: 15px; height: 15px;
    border: 2px solid #111827;
    display: inline-flex; align-items: center; justify-content: center;
    font-weight: 700; font-size: 11px; line-height: 1;
    flex-shrink: 0;
  }
  .branch-code { display: inline-block; min-width: 14mm; border-bottom: 1px dashed #9ca3af; text-align: center; }
  .doc-num-box .doc-lbl { width: 14mm; }
  .doc-num-box .doc-val { flex: 1; border-bottom: 1px dashed #9ca3af; text-align: center; font-weight: 600; min-height: 14px; }

  .items-table {
    width: 100%;
    border-collapse: collapse;
    border: 2px solid #111827;
    font-size: 10.5px;
  }
  .items-table th {
    background: var(--doc-accent);
    color: #ffffff;
    font-weight: 600;
    padding: 5px 6px;
    border: 1.5px solid #111827;
    text-align: center;
  }
  .items-table td {
    border-left: 1.5px solid #111827;
    border-right: 1.5px solid #111827;
    border-bottom: 1px solid #d1d5db;
    padding: 2px 6px;
    height: 18px;
    vertical-align: middle;
  }
  .items-table tbody tr:last-child td { border-bottom: 2px solid #111827; }
  .c-center { text-align: center; }
  .c-left { text-align: left; }
  .c-right { text-align: right; font-variant-numeric: tabular-nums; }

  /* Invoice Totals & Notes */
  .inv-summary-grid {
    display: grid;
    grid-template-columns: 1fr 64mm;
    border-left: 2px solid #111827;
    border-right: 2px solid #111827;
    border-bottom: 2.5px solid #111827;
  }
  .inv-summary-left {
    border-right: 2px solid #111827;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .notes-box { padding: 4px 8px; font-size: 9px; min-height: 40px; flex-shrink: 0; }
  .bill-notes-box {
    border: 1.5px solid #111827;
    padding: 4px 8px;
    margin-top: 4px;
    font-size: 9px;
    flex-shrink: 0;
  }
  .notes-title { margin-bottom: 2px; font-weight: 600; }
  .note-line { font-style: italic; line-height: 1.35; }
  .bahttext-box {
    border-top: 2px solid #111827;
    padding: 5px 8px;
    display: flex;
    gap: 8px;
    align-items: center;
    min-height: 24px;
    font-weight: 700;
  }
  .baht-val { flex: 1; text-align: center; }
  .inv-summary-right { padding: 4px 8px; display: flex; flex-direction: column; justify-content: space-between; }
  .sum-row {
    display: grid;
    grid-template-columns: 26mm 10mm 1fr;
    align-items: center;
    padding: 1.5px 0;
    font-size: 10.5px;
  }
  .sum-row .pct { text-align: center; }
  .sum-row .amt { text-align: right; font-variant-numeric: tabular-nums; }
  .sum-row.total-row { font-weight: 700; }

  /* Bill Totals & Payment Checkboxes */
  .bill-lower-grid {
    display: grid;
    grid-template-columns: 1fr 64mm;
    align-items: stretch;
  }
  .bill-lower-left { display: flex; flex-direction: column; }
  .bill-baht-box {
    border-left: 2px solid #111827;
    border-right: 2px solid #111827;
    border-bottom: 2.5px solid #111827;
    padding: 5px 8px;
    display: flex;
    gap: 8px;
    align-items: center;
    font-weight: 700;
    min-height: 25px;
  }
  .payment-methods-box {
    padding: 10px 8px 4px 12px;
    font-size: 10.5px;
  }
  .pm-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
  }
  .pm-subrow { padding-left: 26px; }
  .pm-lbl { min-width: 17mm; }
  .pm-line {
    border-bottom: 1px dashed #9ca3af;
    min-height: 14px;
    text-align: center;
    padding: 0 4px;
  }
  .amt-line { width: 26mm; }
  .bank-line { width: 32mm; }
  .chq-line { width: 28mm; }
  .date-sub { width: 24mm; }

  .bill-lower-right { display: flex; }
  .bill-totals-box {
    flex: 1;
    display: grid;
    grid-template-columns: 32mm 1fr;
    padding-left: 6px;
  }
  .bill-sum-labels {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 6px 4px;
    font-size: 10.5px;
    height: 92px;
  }
  .bill-sum-labels .bold-lbl { font-weight: 700; }
  .bill-sum-vals {
    border-left: 2px solid #111827;
    border-right: 2px solid #111827;
    border-bottom: 2.5px solid #111827;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 6px 8px 6px 6px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-size: 10.5px;
    height: 92px;
  }
  .bill-sum-vals .bold-val { font-weight: 700; }

  /* Signatures */
  .sig-grid {
    margin-top: auto;
    display: grid;
    gap: 6px;
    padding-top: 6px;
  }
  .inv-sig { grid-template-columns: 1fr 56mm; }
  .bill-sig { grid-template-columns: 1fr 1fr 56mm; }
  .sig-box {
    border: 2px solid #111827;
    padding: 6px 10px;
    min-height: 29mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .sig-caption { font-size: 10px; }
  .sig-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px; }
  .sig-col, .bill-sig-box { display: flex; flex-direction: column; justify-content: flex-end; gap: 4px; font-size: 10px; }
  .sig-line { border-bottom: 1px dashed #9ca3af; height: 14px; }
  .sender-sig-line { position: relative; }
  .sender-sig-line .sig-img {
    position: absolute;
    bottom: 1px;
    left: 50%;
    transform: translateX(-50%);
    max-height: 8mm;
    max-width: 90%;
  }
  .sig-date { display: flex; align-items: center; gap: 6px; }
  .date-line { flex: 1; border-bottom: 1px dashed #9ca3af; height: 12px; }
  .auth-box { text-align: center; }
  .sig-img-wrap { height: 14mm; display: flex; align-items: center; justify-content: center; }
  .sig-img { max-height: 13mm; max-width: 44mm; object-fit: contain; }
  .sig-auth-line { border-top: 1px dashed #9ca3af; padding-top: 3px; font-size: 10px; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
  }
}
