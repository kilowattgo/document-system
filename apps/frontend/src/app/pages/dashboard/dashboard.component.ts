import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, DecimalPipe, IconComponent],
  template: `
    <div class="dash-hero">
      <div class="page-heading" style="margin-bottom: 0;">
        <div>
          <h1>ภาพรวมระบบออกเอกสาร</h1>
          <p>สรุปยอดใบแจ้งหนี้ ใบเสร็จรับเงิน / ใบกำกับภาษี และยอดค้างชำระ</p>
        </div>
        @if (auth.canWrite()) {
          <div class="page-actions">
            <a routerLink="/invoices/new" class="button primary">
              <app-icon name="plus" [size]="16" />
              <span>สร้างใบแจ้งหนี้ / วางบิล</span>
            </a>
            <a routerLink="/bills" [queryParams]="{ pick: '1' }" class="button">
              <app-icon name="receipt" [size]="16" />
              <span>ออกใบเสร็จจากใบแจ้งหนี้</span>
            </a>
          </div>
        }
      </div>
    </div>

    @if (loading()) {
      <div class="panel panel-body">กำลังโหลดข้อมูลสรุป...</div>
    } @else if (data(); as d) {
      <section class="dash-stats-grid" aria-label="สรุปตัวเลขสำคัญ">
        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดแจ้งหนี้ที่ออกแล้ว</div>
          <div class="dash-stat-value">฿{{ d.invoices.total_invoiced | number: '1.2-2' }}</div>
          <div class="dash-stat-sub">ออกแล้ว {{ d.invoices.issued_count }} ใบ · ร่าง {{ d.invoices.draft_count }} ใบ</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดรับชำระแล้ว (ใบเสร็จ)</div>
          <div class="dash-stat-value" style="color: var(--mh-success);">
            ฿{{ d.bills.total_received | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">ออกแล้ว {{ d.bills.issued_count }} ใบ · ร่าง {{ d.bills.draft_count }} ใบ</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดค้างชำระ</div>
          <div class="dash-stat-value" style="color: var(--mh-warning);">
            ฿{{ d.invoices.total_outstanding | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">ลูกค้าที่ใช้งาน {{ d.master.customerCount }} ราย</div>
        </div>

        <div class="dash-stat-card">
          <div class="dash-stat-label">ยอดเกินกำหนดชำระ</div>
          <div class="dash-stat-value" style="color: var(--mh-danger);">
            ฿{{ d.invoices.total_overdue | number: '1.2-2' }}
          </div>
          <div class="dash-stat-sub">เกินกำหนด {{ d.invoices.overdue_count }} ใบ</div>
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
          <a routerLink="/customers" class="dash-quick-card">
            <app-icon name="users" [size]="22" />
            <div>
              <div style="font-weight: 700;">ฐานข้อมูลลูกค้า</div>
              <div style="font-size: 11px; color: var(--mh-muted);">จัดการลูกค้าและนำเข้า Excel</div>
            </div>
          </a>
          <a routerLink="/products" class="dash-quick-card">
            <app-icon name="package" [size]="22" />
            <div>
              <div style="font-weight: 700;">สินค้าและบริการ</div>
              <div style="font-size: 11px; color: var(--mh-muted);">รายการสินค้า {{ d.master.productCount }} รายการ</div>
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
  readonly data = signal<any>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.data.set(await this.api.getDashboardSummary());
    } finally {
      this.loading.set(false);
    }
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
