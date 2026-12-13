import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { IconComponent } from '../../shared/icon.component';
import { PdfPreviewService } from '../../shared/pdf-preview-modal.service';
import { ToastService } from '../../shared/toast.service';

@Component({
  selector: 'app-monthly-report',
  standalone: true,
  imports: [FormsModule, RouterLink, DecimalPipe, IconComponent],
  template: `
    <div class="page-heading">
      <div>
        <h1>สรุปผลกำไรและภาษีรายเดือน (Monthly Profit &amp; VAT Report)</h1>
        <p>ยึดตามวันที่ออกใบแจ้งหนี้ (รายการที่ยังไม่เปิดบิลใช้วันที่บันทึกรายการ) · สูตรกำไร: ยอดขายก่อน VAT − ต้นทุนจ่ายจริงรวม</p>
      </div>
      <div class="page-actions">
        <button type="button" class="button" (click)="exportExcel()">
          <app-icon name="file-spreadsheet" [size]="16" />
          <span>ส่งออก Excel</span>
        </button>
        <button type="button" class="button" (click)="openPdfPreview()">
          <app-icon name="printer" [size]="16" />
          <span>ตัวอย่างรายงาน PDF</span>
        </button>
        <button type="button" class="button primary" (click)="downloadPdf()">
          <app-icon name="download" [size]="16" />
          <span>ดาวน์โหลด PDF</span>
        </button>
      </div>
    </div>

    @if (report(); as rep) {
      <section class="report-kpi-grid" aria-label="สรุปตัวเลขประจำเดือน">
        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดขายก่อน VAT</div>
          <div class="dash-stat-value">฿{{ rep.summary.salesBeforeVat | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">รวม VAT ขาย ฿{{ rep.summary.salesGrandTotal | number: '1.2-2' }}</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ต้นทุนจ่ายจริงรวม</div>
          <div class="dash-stat-value">฿{{ rep.summary.totalExpenseGross | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">ก่อน VAT ฿{{ rep.summary.totalExpenseNet | number: '1.2-2' }} · VAT ซื้อ ฿{{ rep.summary.inputVat | number: '1.2-2' }}</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">กำไรขั้นต้น (Gross Profit)</div>
          <div class="dash-stat-value" [style.color]="rep.summary.grossProfit >= 0 ? 'var(--mh-success)' : 'var(--mh-danger)'">
            ฿{{ rep.summary.grossProfit | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">
            Margin: {{ rep.summary.profitMargin !== null ? rep.summary.profitMargin + '%' : 'N/A' }} · {{ rep.summary.rowCount }} รายการ
          </div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">VAT สุทธิ (ขาย − ซื้อที่ใช้เครดิตได้)</div>
          <div class="dash-stat-value" style="color: var(--mh-primary);">฿{{ rep.summary.netVat | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">ขาย ฿{{ rep.summary.outputVat | number: '1.2-2' }} − ซื้อ ฿{{ rep.summary.eligibleInputVat | number: '1.2-2' }}</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">รับเงินจริงในเดือน (ตามใบเสร็จ)</div>
          <div class="dash-stat-value" style="color: var(--mh-success);">฿{{ rep.summary.receivedInMonth | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">รับแล้วจากบิลเดือนนี้ ฿{{ rep.summary.totalReceived | number: '1.2-2' }}</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ค้างรับ (บิลเดือนนี้)</div>
          <div class="dash-stat-value" style="color: var(--mh-warning);">฿{{ rep.summary.totalOutstanding | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">ยอดรอรับชำระคงเหลือ</div>
        </div>
      </section>
    }

    <section class="panel" style="margin-top: 16px;">
      <div class="pmts-filters">
        <div class="pmts-filter-grid">
          <label>
            เดือน / ปี
            <input type="month" [ngModel]="month()" (ngModelChange)="month.set($event); load()" />
          </label>
          <label>
            ลูกค้า
            <select [ngModel]="customerId()" (ngModelChange)="customerId.set($event); load()">
              <option value="">ทั้งหมด</option>
              @for (c of customers(); track c.id) {
                <option [value]="c.id">{{ c.name }}</option>
              }
            </select>
          </label>
          <label>
            ผู้จ่ายเงิน (ต้นทุน)
            <select [ngModel]="payer()" (ngModelChange)="payer.set($event); load()">
              <option value="">ทั้งหมด</option>
              @for (p of payers(); track p) {
                <option [value]="p">{{ p }}</option>
              }
            </select>
          </label>
          <label>
            สถานะชำระเงิน
            <select [ngModel]="paymentStatus()" (ngModelChange)="paymentStatus.set($event); load()">
              <option value="all">ทั้งหมด</option>
              <option value="unpaid">ยังไม่ชำระ</option>
              <option value="partially_paid">ชำระบางส่วน</option>
              <option value="paid">ชำระครบแล้ว</option>
            </select>
          </label>
          <label>
            สถานะจัดส่ง
            <select [ngModel]="deliveryStatus()" (ngModelChange)="deliveryStatus.set($event); load()">
              <option value="all">ทั้งหมด</option>
              <option value="pending">รอดำเนินการ</option>
              <option value="purchased">สั่งซื้อแล้ว</option>
              <option value="delivered">ส่งแล้ว</option>
            </select>
          </label>
        </div>
      </div>

      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>วันที่</th>
              <th>ลูกค้า / PO</th>
              <th>รายละเอียดสินค้า</th>
              <th>ผู้จ่าย</th>
              <th>ใบแจ้งหนี้</th>
              <th class="number">ต้นทุนจ่ายจริง</th>
              <th class="number">VAT ซื้อ</th>
              <th class="number">ขายก่อน VAT</th>
              <th class="number">VAT ขาย</th>
              <th class="number">กำไรขั้นต้น</th>
              <th class="number">Margin</th>
              <th>จัดส่ง / ชำระ</th>
              <th class="number">ค้างรับ</th>
            </tr>
          </thead>
          <tbody>
            @if (report(); as rep) {
              @for (r of rep.rows; track r.rowKey) {
                <tr>
                  <td style="white-space: nowrap;">
                    <div>{{ r.date }}</div>
                    @if (r.transactionId) {
                      <a [routerLink]="['/transactions', r.transactionId]" style="font-size: 11px;">{{ r.refCode }}</a>
                    }
                  </td>
                  <td>
                    <div style="font-weight: 600;">{{ r.customerName }}</div>
                    <div style="font-size: 11px; color: var(--mh-muted);">PO: {{ r.poNumber || '—' }}</div>
                  </td>
                  <td style="max-width: 220px;">
                    <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" [title]="r.description">
                      {{ r.description || '—' }}
                    </div>
                  </td>
                  <td>{{ r.payers || '—' }}</td>
                  <td>
                    @if (r.invoiceId) {
                      <a [routerLink]="['/invoices', r.invoiceId]" style="font-weight: 600;">{{ r.invoiceNumber }}</a>
                    } @else {
                      <span class="badge badge-neutral">ยังไม่เปิดบิล</span>
                    }
                  </td>
                  <td class="number">{{ r.totalExpenseGross | number: '1.2-2' }}</td>
                  <td class="number">{{ r.inputVat | number: '1.2-2' }}</td>
                  <td class="number">{{ r.salesBeforeVat | number: '1.2-2' }}</td>
                  <td class="number">{{ r.outputVat | number: '1.2-2' }}</td>
                  <td class="number" [style.color]="r.grossProfit >= 0 ? 'var(--mh-success)' : 'var(--mh-danger)'" style="font-weight: 700;">
                    {{ r.grossProfit | number: '1.2-2' }}
                  </td>
                  <td class="number">{{ r.profitMargin !== null ? r.profitMargin + '%' : 'N/A' }}</td>
                  <td>
                    <span class="badge" [class]="payBadge(r.paymentStatus)">{{ payLabel(r.paymentStatus) }}</span>
                  </td>
                  <td class="number">{{ r.outstandingAmount | number: '1.2-2' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="13" class="empty-state">
                    {{ loading() ? 'กำลังโหลดรายงาน...' : 'ไม่มีรายการในเดือนที่เลือก' }}
                  </td>
                </tr>
              }
            }
          </tbody>
          @if (report(); as rep) {
            @if (rep.rows.length > 0) {
              <tfoot>
                <tr style="background: var(--mh-surface-muted); font-weight: 700;">
                  <td colspan="5">รวมทั้งหมด ({{ rep.summary.rowCount }} รายการ)</td>
                  <td class="number">{{ rep.summary.totalExpenseGross | number: '1.2-2' }}</td>
                  <td class="number">{{ rep.summary.inputVat | number: '1.2-2' }}</td>
                  <td class="number">{{ rep.summary.salesBeforeVat | number: '1.2-2' }}</td>
                  <td class="number">{{ rep.summary.outputVat | number: '1.2-2' }}</td>
                  <td class="number" [style.color]="rep.summary.grossProfit >= 0 ? 'var(--mh-success)' : 'var(--mh-danger)'">
                    {{ rep.summary.grossProfit | number: '1.2-2' }}
                  </td>
                  <td class="number">{{ rep.summary.profitMargin !== null ? rep.summary.profitMargin + '%' : 'N/A' }}</td>
                  <td>VAT สุทธิ: {{ rep.summary.netVat | number: '1.2-2' }}</td>
                  <td class="number">{{ rep.summary.totalOutstanding | number: '1.2-2' }}</td>
                </tr>
              </tfoot>
            }
          }
        </table>
      </div>
    </section>
  `,
  styles: [
    `
      .report-kpi-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 14px;
      }
      @media (max-width: 1100px) {
        .report-kpi-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @media (max-width: 600px) {
        .report-kpi-grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class MonthlyReportComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly pdfPreview = inject(PdfPreviewService);
  private readonly toast = inject(ToastService);

  readonly loading = signal(false);
  readonly month = signal(new Date().toISOString().slice(0, 7));
  readonly customerId = signal('');
  readonly payer = signal('');
  readonly paymentStatus = signal('all');
  readonly deliveryStatus = signal('all');

  readonly customers = signal<any[]>([]);
  readonly payers = signal<string[]>([]);
  readonly report = signal<any>(null);

  async ngOnInit(): Promise<void> {
    this.customers.set(await this.api.listCustomers(undefined, 'true'));
    await this.load();
  }

  private queryParams() {
    return {
      month: this.month(),
      customerId: this.customerId(),
      payer: this.payer(),
      paymentStatus: this.paymentStatus(),
      deliveryStatus: this.deliveryStatus(),
    };
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await this.api.getMonthlyReport(this.queryParams());
      this.report.set(res);
      this.payers.set(res.payers || []);
    } finally {
      this.loading.set(false);
    }
  }

  async exportExcel(): Promise<void> {
    try {
      const blob = await this.api.exportMonthlyReportExcel(this.queryParams());
      this.api.downloadBlob(blob, `monthly-report-${this.month()}.xlsx`);
      this.toast.success('ดาวน์โหลด Excel เรียบร้อยแล้ว');
    } catch {
      this.toast.error('ไม่สามารถส่งออก Excel ได้');
    }
  }

  openPdfPreview(): void {
    void this.pdfPreview.open({
      title: `รายงานสรุปกำไรและภาษีประจำเดือน ${this.month()}`,
      filename: `monthly-report-${this.month()}.pdf`,
      showCopyToggle: false,
      loadPdf: () => this.api.exportMonthlyReportPdfBlob(this.queryParams(), false),
    });
  }

  async downloadPdf(): Promise<void> {
    try {
      const blob = await this.api.exportMonthlyReportPdfBlob(this.queryParams(), true);
      this.api.downloadBlob(blob, `monthly-report-${this.month()}.pdf`);
    } catch {
      this.toast.error('ไม่สามารถสร้างไฟล์ PDF ได้');
    }
  }

  payBadge(status: string): string {
    if (status === 'paid') return 'badge-success';
    if (status === 'partially_paid') return 'badge-warning';
    return 'badge-neutral';
  }

  payLabel(status: string): string {
    if (status === 'paid') return 'ชำระครบ';
    if (status === 'partially_paid') return 'บางส่วน';
    return 'รอชำระ';
  }
}
