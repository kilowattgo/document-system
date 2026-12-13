import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { DateRangePickerComponent } from '../../shared/date-range-picker.component';
import { IconComponent } from '../../shared/icon.component';
import {
  RowAction,
  RowActionMenuComponent,
  SortHeaderComponent,
  TablePaginatorComponent,
} from '../../shared/table-patterns';
import { ToastService } from '../../shared/toast.service';

@Component({
  selector: 'app-transactions-list',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    DecimalPipe,
    IconComponent,
    DateRangePickerComponent,
    SortHeaderComponent,
    TablePaginatorComponent,
    RowActionMenuComponent,
  ],
  template: `
    <div class="page-heading">
      <div>
        <h1>รายการซื้อ-ขายและต้นทุน (Sales &amp; Purchase)</h1>
        <p>บันทึกรายการขายพร้อมต้นทุนซื้อ/ค่าใช้จ่าย เพื่อคำนวณกำไรขั้นต้น และส่งต่อสร้างใบแจ้งหนี้ได้ทันที</p>
      </div>
      <div class="page-actions">
        <a routerLink="/reports/monthly" class="button">
          <app-icon name="bar-chart" [size]="16" />
          <span>สรุปกำไรรายเดือน</span>
        </a>
        @if (auth.canWrite()) {
          <a routerLink="/transactions/new" class="button primary">
            <app-icon name="plus" [size]="16" />
            <span>บันทึกรายการซื้อ-ขายใหม่</span>
          </a>
        }
      </div>
    </div>

    <section class="panel overflow-visible">
      <div class="pmts-filters">
        <div class="pmts-filter-head">
          <div class="pmts-search-row">
            <div class="input-icon">
              <span class="leading-icon"><app-icon name="search" [size]="15" /></span>
              <input
                type="search"
                placeholder="ค้นหาเลข TX, PO Number, สินค้า, ใบแจ้งหนี้ หรือลูกค้า..."
                [ngModel]="q()"
                (ngModelChange)="onSearchInput($event)"
                (keyup.enter)="applyFilters()"
              />
            </div>
            <button type="button" class="button" (click)="applyFilters()">ค้นหา</button>
          </div>
          <div class="pmts-filter-summary">
            @if (activeFilterCount() > 0) {
              <span>ตัวกรอง {{ activeFilterCount() }} รายการ</span>
              <button type="button" class="text-button" (click)="clearFilters()">ล้างตัวกรอง</button>
            }
          </div>
        </div>

        <div class="pmts-filter-grid">
          <label>
            สถานะจัดส่ง
            <select [ngModel]="deliveryStatus()" (ngModelChange)="deliveryStatus.set($event); applyFilters()">
              <option value="all">ทั้งหมด</option>
              <option value="pending">รอดำเนินการ</option>
              <option value="purchased">สั่งซื้อแล้ว</option>
              <option value="delivered">ส่งสินค้าแล้ว</option>
              <option value="cancelled">ยกเลิก</option>
            </select>
          </label>
          <label>
            การออกใบแจ้งหนี้
            <select [ngModel]="invoiced()" (ngModelChange)="invoiced.set($event); applyFilters()">
              <option value="all">ทั้งหมด</option>
              <option value="no">ยังไม่เปิดใบแจ้งหนี้</option>
              <option value="yes">เปิดใบแจ้งหนี้แล้ว</option>
            </select>
          </label>
          <label>
            ช่วงวันที่รายการ
            <app-date-range-picker [from]="dateFrom()" [to]="dateTo()" (rangeChange)="onDateRangeChange($event)" />
          </label>
        </div>
      </div>

      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th [attr.aria-sort]="ariaSort('ref_code')">
                <app-sort-header label="เลขอ้างอิง" [direction]="sortDirFor('ref_code')" (sort)="toggleSort('ref_code')" />
              </th>
              <th [attr.aria-sort]="ariaSort('transaction_date')">
                <app-sort-header label="วันที่" [direction]="sortDirFor('transaction_date')" (sort)="toggleSort('transaction_date')" />
              </th>
              <th [attr.aria-sort]="ariaSort('customer_name')">
                <app-sort-header label="ลูกค้า / PO" [direction]="sortDirFor('customer_name')" (sort)="toggleSort('customer_name')" />
              </th>
              <th>รายการสินค้า</th>
              <th class="number" [attr.aria-sort]="ariaSort('total_expense_gross')">
                <app-sort-header
                  label="ต้นทุนรวม"
                  [numeric]="true"
                  [direction]="sortDirFor('total_expense_gross')"
                  (sort)="toggleSort('total_expense_gross')"
                />
              </th>
              <th class="number" [attr.aria-sort]="ariaSort('sales_subtotal')">
                <app-sort-header
                  label="ขายก่อน VAT"
                  [numeric]="true"
                  [direction]="sortDirFor('sales_subtotal')"
                  (sort)="toggleSort('sales_subtotal')"
                />
              </th>
              <th class="number" [attr.aria-sort]="ariaSort('gross_profit')">
                <app-sort-header
                  label="กำไรขั้นต้น"
                  [numeric]="true"
                  [direction]="sortDirFor('gross_profit')"
                  (sort)="toggleSort('gross_profit')"
                />
              </th>
              <th>จัดส่ง</th>
              <th>ใบแจ้งหนี้</th>
              <th class="table-action-column">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            @for (row of items(); track row.id) {
              <tr>
                <td>
                  <a [routerLink]="['/transactions', row.id]" style="font-weight: 600;">{{ row.ref_code }}</a>
                  @if (row.status === 'draft') {
                    <div style="font-size: 10px; color: var(--mh-muted);">ฉบับร่าง</div>
                  }
                </td>
                <td>{{ row.transaction_date }}</td>
                <td>
                  <div style="font-weight: 600;">{{ row.customer_name }}</div>
                  <div style="font-size: 11px; color: var(--mh-muted);">PO: {{ row.po_number || '—' }}</div>
                </td>
                <td style="max-width: 240px;">
                  <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" [title]="row.item_summary || ''">
                    {{ row.item_summary || '—' }}
                  </div>
                  @if (row.payers) {
                    <div style="font-size: 11px; color: var(--mh-muted);">ผู้จ่าย: {{ row.payers }}</div>
                  }
                </td>
                <td class="number">{{ row.total_expense_gross | number: '1.2-2' }}</td>
                <td class="number">{{ row.sales_subtotal | number: '1.2-2' }}</td>
                <td class="number">
                  <div [style.color]="row.gross_profit >= 0 ? 'var(--mh-success)' : 'var(--mh-danger)'" style="font-weight: 700;">
                    {{ row.gross_profit | number: '1.2-2' }}
                  </div>
                  <div style="font-size: 11px; color: var(--mh-muted);">
                    {{ row.profit_margin !== null && row.profit_margin !== undefined ? row.profit_margin + '%' : 'N/A' }}
                  </div>
                </td>
                <td>
                  <span class="badge" [class]="deliveryBadge(row.delivery_status)">
                    {{ deliveryLabel(row.delivery_status) }}
                  </span>
                </td>
                <td>
                  @if (row.invoice_id) {
                    <a [routerLink]="['/invoices', row.invoice_id]" style="font-weight: 600;">
                      {{ row.invoice_number || row.invoice_draft_ref }}
                    </a>
                  } @else {
                    <span class="badge badge-neutral">ยังไม่เปิดบิล</span>
                  }
                </td>
                <td class="table-action-column">
                  <app-row-action-menu [recordLabel]="row.ref_code" [actions]="rowActions(row)" />
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="10" class="empty-state">
                  {{ loading() ? 'กำลังโหลดข้อมูล...' : 'ยังไม่มีรายการซื้อ-ขาย' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <app-table-paginator
        [total]="total()"
        [page]="page()"
        [pageSize]="pageSize()"
        (pageChange)="page.set($event); load()"
        (pageSizeChange)="pageSize.set($event); page.set(1); load()"
      />
    </section>
  `,
})
export class TransactionsListComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);

  readonly items = signal<any[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly pageSize = signal(10);
  readonly loading = signal(false);

  readonly q = signal('');
  readonly deliveryStatus = signal('all');
  readonly invoiced = signal('all');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly sortBy = signal('id');
  readonly sortDir = signal<'asc' | 'desc'>('desc');
  private debounceTimer: any;

  readonly activeFilterCount = computed(() => {
    let count = 0;
    if (this.q().trim()) count++;
    if (this.deliveryStatus() !== 'all') count++;
    if (this.invoiced() !== 'all') count++;
    if (this.dateFrom() || this.dateTo()) count++;
    return count;
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  onSearchInput(val: string): void {
    this.q.set(val);
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.page.set(1);
      void this.load();
    }, 350);
  }

  applyFilters(): void {
    this.page.set(1);
    void this.load();
  }

  onDateRangeChange(range: { from: string; to: string }): void {
    this.dateFrom.set(range.from);
    this.dateTo.set(range.to);
    this.applyFilters();
  }

  clearFilters(): void {
    this.q.set('');
    this.deliveryStatus.set('all');
    this.invoiced.set('all');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.page.set(1);
    void this.load();
  }

  sortDirFor(col: string): '' | 'asc' | 'desc' {
    return this.sortBy() === col ? this.sortDir() : '';
  }

  ariaSort(col: string): string {
    if (this.sortBy() !== col) return 'none';
    return this.sortDir() === 'asc' ? 'ascending' : 'descending';
  }

  toggleSort(col: string): void {
    if (this.sortBy() === col) {
      this.sortDir.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortBy.set(col);
      this.sortDir.set('desc');
    }
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await this.api.listTransactions({
        q: this.q(),
        deliveryStatus: this.deliveryStatus(),
        invoiced: this.invoiced(),
        dateFrom: this.dateFrom(),
        dateTo: this.dateTo(),
        sortBy: this.sortBy(),
        sortDir: this.sortDir(),
        page: this.page(),
        pageSize: this.pageSize(),
      });
      this.items.set(res.items);
      this.total.set(res.total);
      this.page.set(res.page);
    } finally {
      this.loading.set(false);
    }
  }

  rowActions(row: any): RowAction[] {
    const actions: RowAction[] = [
      { label: 'เปิดดู / แก้ไขรายการ', path: ['/transactions', String(row.id)] },
    ];
    if (row.invoice_id) {
      actions.push({
        label: `เปิดใบแจ้งหนี้ (${row.invoice_number || row.invoice_draft_ref})`,
        path: ['/invoices', String(row.invoice_id)],
      });
    } else if (this.auth.canWrite() && row.status !== 'cancelled') {
      actions.push({
        label: 'สร้างใบแจ้งหนี้ (Invoice)',
        run: () => void this.generateInvoice(row),
      });
    }
    if (this.auth.isAdmin()) {
      actions.push({ label: 'ลบรายการ (ถาวร)', destructive: true, run: () => void this.deleteRow(row) });
    }
    return actions;
  }

  async generateInvoice(row: any): Promise<void> {
    let createdInvoiceId: number | null = null;
    const ok = await this.confirm.run(
      {
        title: 'สร้างใบแจ้งหนี้จากรายการซื้อ-ขาย?',
        message: `ระบบจะดึงลูกค้า PO (${row.po_number}) และรายการขายจาก ${row.ref_code} ไปสร้างร่างใบแจ้งหนี้`,
        confirmLabel: 'สร้างใบแจ้งหนี้',
      },
      async () => {
        const inv = await this.api.generateInvoiceFromTransaction(row.id);
        createdInvoiceId = inv.id;
      },
    );
    if (ok && createdInvoiceId) {
      this.toast.success('สร้างร่างใบแจ้งหนี้เรียบร้อยแล้ว');
      void this.router.navigate(['/invoices', createdInvoiceId]);
    }
  }

  async deleteRow(row: any): Promise<void> {
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันลบรายการซื้อ-ขายถาวร?',
        message: `ต้องการลบ ${row.ref_code} ออกจากระบบถาวรใช่หรือไม่?`,
        confirmLabel: 'ลบถาวร',
        tone: 'danger',
      },
      async () => {
        await this.api.deleteTransaction(row.id);
      },
    );
    if (ok) {
      this.toast.success(`ลบรายการ ${row.ref_code} เรียบร้อยแล้ว`);
      await this.load();
    }
  }

  deliveryBadge(status: string): string {
    if (status === 'delivered') return 'badge-success';
    if (status === 'purchased') return 'badge-primary';
    if (status === 'cancelled') return 'badge-danger';
    return 'badge-neutral';
  }

  deliveryLabel(status: string): string {
    if (status === 'delivered') return 'ส่งแล้ว';
    if (status === 'purchased') return 'สั่งซื้อแล้ว';
    if (status === 'cancelled') return 'ยกเลิก';
    return 'รอดำเนินการ';
  }
}
