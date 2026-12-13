import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [FormsModule, RouterLink, DecimalPipe, IconComponent],
  template: `
    <div class="dash-hero">
      <div class="page-heading" style="margin-bottom: 0;">
        <div>
          <h1>ภาพรวมธุรกิจซื้อมาขายไปและกำไรรายเดือน</h1>
          <p>สรุปยอดขาย ต้นทุน กำไรขั้นต้น ภาษีมูลค่าเพิ่ม และสถานะใบแจ้งหนี้ / ใบเสร็จ</p>
        </div>
        <div class="page-actions">
          <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600;">
            <span>ประจำเดือน</span>
            <input
              type="month"
              style="width: 155px; height: 36px;"
              [ngModel]="selectedMonth()"
              (ngModelChange)="onMonthChange($event)"
            />
          </label>
          <a routerLink="/reports/monthly" class="button">
            <app-icon name="bar-chart" [size]="16" />
            <span>รายงานรายเดือน</span>
          </a>
          @if (auth.canWrite()) {
            <a routerLink="/transactions/new" class="button primary">
              <app-icon name="plus" [size]="16" />
              <span>บันทึกรายการซื้อ-ขาย</span>
            </a>
          }
        </div>
      </div>
    </div>

    @if (loading()) {
      <div class="panel panel-body">กำลังโหลดข้อมูลสรุป...</div>
    } @else if (data(); as d) {
      <section class="dash-stats-grid" aria-label="สรุปกำไรและภาษีประจำเดือน">
        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดขายก่อน VAT ({{ d.selectedMonth }})</div>
          <div class="dash-stat-value">฿{{ d.profitSummary?.salesBeforeVat | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">รวม VAT ขาย ฿{{ d.profitSummary?.salesGrandTotal | number: '1.2-2' }}</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ต้นทุนจ่ายจริงรวม ({{ d.selectedMonth }})</div>
          <div class="dash-stat-value" style="color: var(--mh-warning);">
            ฿{{ d.profitSummary?.totalExpenseGross | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">VAT ซื้อ ฿{{ d.profitSummary?.inputVat | number: '1.2-2' }}</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">กำไรขั้นต้น ({{ d.selectedMonth }})</div>
          <div
            class="dash-stat-value"
            [style.color]="(d.profitSummary?.grossProfit ?? 0) >= 0 ? 'var(--mh-success)' : 'var(--mh-danger)'"
          >
            ฿{{ d.profitSummary?.grossProfit | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">
            Profit Margin: {{ d.profitSummary?.profitMargin !== null && d.profitSummary?.profitMargin !== undefined ? d.profitSummary.profitMargin + '%' : 'N/A' }}
          </div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">VAT สุทธิ (ขาย − ซื้อ)</div>
          <div class="dash-stat-value" style="color: var(--mh-primary);">
            ฿{{ d.profitSummary?.netVat | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">
            ขาย ฿{{ d.profitSummary?.outputVat | number: '1.2-2' }} − ซื้อ ฿{{ d.profitSummary?.eligibleInputVat | number: '1.2-2' }}
          </div>
        </div>
      </section>

      <section class="dash-stats-grid" style="margin-top: 14px;" aria-label="สรุปเอกสารและลูกหนี้สะสม">
        <div class="dash-stat-card">
          <div class="dash-stat-label">รับเงินจริงในเดือน (ตามใบเสร็จ)</div>
          <div class="dash-stat-value" style="color: var(--mh-success);">
            ฿{{ d.profitSummary?.receivedInMonth | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">ยอดรับสะสมทั้งหมด ฿{{ d.bills.total_received | number: '1.2-2' }}</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดแจ้งหนี้สะสมที่ออกแล้ว</div>
          <div class="dash-stat-value">฿{{ d.invoices.total_invoiced | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">ออกแล้ว {{ d.invoices.issued_count }} ใบ · ร่าง {{ d.invoices.draft_count }} ใบ</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ลูกหนี้ค้างรับสะสม</div>
          <div class="dash-stat-value" style="color: var(--mh-warning);">
            ฿{{ d.invoices.total_outstanding | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">ลูกค้า {{ d.master.customerCount }} ราย · ผู้ขาย {{ d.master.supplierCount }} ราย</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดเกินกำหนดชำระ</div>
          <div class="dash-stat-value" style="color: var(--mh-danger);">
            ฿{{ d.invoices.total_overdue | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">เกินกำหนด {{ d.invoices.overdue_count }} ใบ</div>
        </div>
      </section>

      <section class="dash-panel" style="margin-top: 20px;">
        <div class="panel-heading">
          <h2>แนวโน้มยอดขาย ต้นทุน และกำไร (6 เดือนล่าสุด)</h2>
          <div style="display: flex; align-items: center; gap: 14px; font-size: 12px; color: var(--mh-muted);">
            <span style="display: inline-flex; align-items: center; gap: 6px;">
              <span style="width: 10px; height: 10px; border-radius: 3px; background: #6366f1;"></span> ยอดขายก่อน VAT
            </span>
            <span style="display: inline-flex; align-items: center; gap: 6px;">
              <span style="width: 10px; height: 10px; border-radius: 3px; background: #f59e0b;"></span> ต้นทุนรวม
            </span>
            <span style="display: inline-flex; align-items: center; gap: 6px;">
              <span style="width: 10px; height: 10px; border-radius: 3px; background: #10b981;"></span> กำไรขั้นต้น
            </span>
          </div>
        </div>
        <div class="panel-body">
          <svg viewBox="0 0 720 220" style="width: 100%; height: 220px; display: block;" role="img" aria-label="กราฟยอดขาย ต้นทุน และกำไร 6 เดือนล่าสุด">
            @for (g of [0, 1, 2, 3]; track g) {
              <line
                x1="44"
                [attr.y1]="24 + g * 48"
                x2="704"
                [attr.y2]="24 + g * 48"
                stroke="var(--mh-border)"
                stroke-dasharray="3 3"
              />
            }
            <line x1="44" y1="184" x2="704" y2="184" stroke="var(--mh-border-strong)" />

            @for (pt of d.monthlyTrend || []; track pt.month; let idx = $index) {
              <g [attr.transform]="'translate(' + (58 + idx * 108) + ', 0)'">
                <rect
                  x="0"
                  [attr.y]="barY(pt.salesBeforeVat)"
                  width="22"
                  [attr.height]="barH(pt.salesBeforeVat)"
                  rx="4"
                  fill="#6366f1"
                >
                  <title>{{ pt.month }} ยอดขายก่อน VAT: ฿{{ pt.salesBeforeVat | number: '1.2-2' }}</title>
                </rect>
                <rect
                  x="26"
                  [attr.y]="barY(pt.totalExpenseGross)"
                  width="22"
                  [attr.height]="barH(pt.totalExpenseGross)"
                  rx="4"
                  fill="#f59e0b"
                >
                  <title>{{ pt.month }} ต้นทุนรวม: ฿{{ pt.totalExpenseGross | number: '1.2-2' }}</title>
                </rect>
                <rect
                  x="52"
                  [attr.y]="barY(pt.grossProfit > 0 ? pt.grossProfit : 0)"
                  width="22"
                  [attr.height]="barH(pt.grossProfit > 0 ? pt.grossProfit : 0)"
                  rx="4"
                  [attr.fill]="pt.grossProfit >= 0 ? '#10b981' : '#ef4444'"
                >
                  <title>{{ pt.month }} กำไรขั้นต้น: ฿{{ pt.grossProfit | number: '1.2-2' }}</title>
                </rect>
                <text x="37" y="204" text-anchor="middle" font-size="11" fill="var(--mh-muted)">{{ pt.label }}</text>
              </g>
            }
          </svg>
        </div>
      </section>

      <section class="dash-panels-grid">
        <div class="dash-panel">
          <div class="panel-heading">
            <h2>ใบแจ้งหนี้ / วางบิล ล่าสุด</h2>
            <a routerLink="/invoices" class="text-button">ดูทั้งหมด</a>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่</th>
                  <th>ลูกค้า</th>
                  <th class="number">ยอดสุทธิ</th>
                  <th>สถานะ</th>
                </tr>
              </thead>
              <tbody>
                @for (inv of d.recentInvoices; track inv.id) {
                  <tr>
                    <td>
                      <a [routerLink]="['/invoices', inv.id]">{{ inv.doc_number }}</a>
                    </td>
                    <td>{{ inv.customer_name }}</td>
                    <td class="number">{{ inv.grand_total | number: '1.2-2' }}</td>
                    <td>
                      <span class="badge" [class]="statusBadge(inv.status)">
                        {{ statusLabel(inv.status) }}
                      </span>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="4" class="empty-state">ยังไม่มีใบแจ้งหนี้</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="dash-panel">
          <div class="panel-heading">
            <h2>ใบเสร็จรับเงิน / ใบกำกับภาษี ล่าสุด</h2>
            <a routerLink="/bills" class="text-button">ดูทั้งหมด</a>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่</th>
                  <th>ลูกค้า</th>
                  <th class="number">ยอดรวม</th>
                  <th>สถานะ</th>
                </tr>
              </thead>
              <tbody>
                @for (bill of d.recentBills; track bill.id) {
                  <tr>
                    <td>
                      <a [routerLink]="['/bills', bill.id]">{{ bill.doc_number }}</a>
                    </td>
                    <td>{{ bill.customer_name }}</td>
                    <td class="number">{{ bill.grand_total | number: '1.2-2' }}</td>
                    <td>
                      <span class="badge" [class]="statusBadge(bill.status)">
                        {{ statusLabel(bill.status) }}
                      </span>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="4" class="empty-state">ยังไม่มีใบเสร็จรับเงิน / ใบกำกับภาษี</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="dash-quick-section">
        <h2 style="font-size: 16px; margin: 0;">ทางลัดการทำงาน</h2>
        <div class="dash-quick-grid">
          <a routerLink="/transactions/new" class="dash-quick-card">
            <app-icon name="shopping-cart" [size]="22" />
            <div>
              <div style="font-weight: 700;">บันทึกรายการซื้อ-ขาย</div>
              <div style="font-size: 11px; color: var(--mh-muted);">ลงต้นทุนซื้อ + ราคาขาย + กำไร</div>
            </div>
          </a>
          <a routerLink="/reports/monthly" class="dash-quick-card">
            <app-icon name="bar-chart" [size]="22" />
            <div>
              <div style="font-weight: 700;">สรุปกำไรและ VAT รายเดือน</div>
              <div style="font-size: 11px; color: var(--mh-muted);">ส่งออก Excel และ PDF</div>
            </div>
          </a>
          <a routerLink="/invoices/new" class="dash-quick-card">
            <app-icon name="file-text" [size]="22" />
            <div>
              <div style="font-weight: 700;">สร้างใบแจ้งหนี้ / วางบิล</div>
              <div style="font-size: 11px; color: var(--mh-muted);">ออกใบแจ้งหนี้ + PDF 3 ชุด</div>
            </div>
          </a>
          <a routerLink="/bills" [queryParams]="{ pick: '1' }" class="dash-quick-card">
            <app-icon name="receipt" [size]="22" />
            <div>
              <div style="font-weight: 700;">ออกใบเสร็จ / ใบกำกับภาษี</div>
              <div style="font-size: 11px; color: var(--mh-muted);">ดึงจากใบแจ้งหนี้ + PDF 2 ชุด</div>
            </div>
          </a>
        </div>
      </section>
    }
  `,
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly selectedMonth = signal(new Date().toISOString().slice(0, 7));
  readonly data = signal<any>(null);

  readonly chartMax = computed(() => {
    const trend: any[] = this.data()?.monthlyTrend || [];
    let maxVal = 100;
    for (const pt of trend) {
      maxVal = Math.max(
        maxVal,
        Number(pt.salesBeforeVat || 0),
        Number(pt.totalExpenseGross || 0),
        Math.max(0, Number(pt.grossProfit || 0)),
      );
    }
    return maxVal;
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async onMonthChange(month: string): Promise<void> {
    if (!month) return;
    this.selectedMonth.set(month);
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.data.set(await this.api.getDashboardSummary(this.selectedMonth()));
    } finally {
      this.loading.set(false);
    }
  }

  barH(value: number): number {
    const v = Math.max(0, Number(value) || 0);
    if (v === 0) return 2;
    return Math.max(4, Math.round((v / this.chartMax()) * 154));
  }

  barY(value: number): number {
    return 184 - this.barH(value);
  }

  statusBadge(status: string): string {
    if (status === 'issued') return 'badge-success';
    if (status === 'cancelled') return 'badge-danger';
    return 'badge-neutral';
  }

  statusLabel(status: string): string {
    if (status === 'issued') return 'ออกเอกสารแล้ว';
    if (status === 'cancelled') return 'ยกเลิกแล้ว';
    return 'ฉบับร่าง';
  }
}
