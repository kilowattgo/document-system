import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { DateRangePickerComponent } from '../../shared/date-range-picker.component';
import { IconComponent } from '../../shared/icon.component';
import { PdfPreviewService } from '../../shared/pdf-preview-modal.service';
import {
  RowAction,
  RowActionMenuComponent,
  SortHeaderComponent,
  TablePaginatorComponent,
} from '../../shared/table-patterns';
import { ToastService } from '../../shared/toast.service';

@Component({
  selector: 'app-bills-list',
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
        <h1>ใบเสร็จรับเงิน / ใบกำกับภาษี</h1>
        <p>ดึงข้อมูลจากใบแจ้งหนี้ที่ออกแล้วมาออกใบเสร็จรับเงิน / ใบกำกับภาษี และส่งออก PDF (2 ชุด: ต้นฉบับ + สำเนา)</p>
      </div>
      <div class="page-actions">
        <button type="button" class="button" (click)="exportExcel()">
          <app-icon name="file-spreadsheet" [size]="16" />
          <span>ส่งออก Excel</span>
        </button>
        @if (selectedIds().length > 0) {
          <button type="button" class="button" (click)="bulkExportPdf()">
            <app-icon name="archive" [size]="16" />
            <span>ส่งออก PDF ที่เลือก ({{ selectedIds().length }})</span>
          </button>
          @if (auth.isAdmin()) {
            <button type="button" class="button danger" (click)="bulkDeleteSelected()">
              <span>ลบที่เลือก ({{ selectedIds().length }})</span>
            </button>
          }
        }
        @if (auth.canWrite()) {
          <button
            type="button"
            class="button primary"
            [disabled]="pickerOpen() && pickedInvIds().length > 1"
            (click)="openInvoicePicker()"
          >
            <app-icon name="receipt" [size]="16" />
            <span>ดึงใบแจ้งหนี้มาออกใบเสร็จ</span>
          </button>
          <button type="button" class="button success" (click)="openInvoicePicker()">
            <app-icon name="copy" [size]="16" />
            <span>Transfer จากใบแจ้งหนี้</span>
          </button>
        }
      </div>
    </div>

    @if (pickerOpen()) {
      <section class="panel" style="margin-bottom: 16px;">
        <div class="panel-heading">
          <h2>เลือกใบแจ้งหนี้ที่ออกแล้วเพื่อดึงข้อมูลหรือ Transfer เป็นใบเสร็จรับเงิน / ใบกำกับภาษี</h2>
          <button type="button" class="button compact" (click)="closePicker()">ปิด</button>
        </div>
        <div class="pmts-filters">
          <div class="pmts-filter-head">
            <div class="pmts-search-row">
              <div class="input-icon">
                <span class="leading-icon"><app-icon name="search" [size]="15" /></span>
                <input
                  type="search"
                  placeholder="ค้นหาเลขที่ใบแจ้งหนี้ หรือชื่อลูกค้า..."
                  [ngModel]="invSearch()"
                  (ngModelChange)="invSearch.set($event)"
                />
              </div>
            </div>
          </div>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 40px;">
                  <input
                    type="checkbox"
                    aria-label="เลือกใบแจ้งหนี้ทั้งหมด"
                    [checked]="allPickedSelected()"
                    (change)="togglePickAll($event)"
                  />
                </th>
                <th>เลขที่ใบแจ้งหนี้</th>
                <th>วันที่</th>
                <th>ลูกค้า</th>
                <th>PO Number</th>
                <th class="number">ยอดสุทธิ</th>
                <th>สถานะชำระ</th>
              </tr>
            </thead>
            <tbody>
              @for (inv of filteredAvailableInvoices(); track inv.id) {
                <tr>
                  <td>
                    <input
                      type="checkbox"
                      [checked]="pickedInvIds().includes(inv.id)"
                      (change)="togglePickInvoice(inv, $event)"
                    />
                  </td>
                  <td style="font-weight: 600;">{{ inv.number }}</td>
                  <td>{{ inv.issue_date }}</td>
                  <td>{{ inv.customer_name }}</td>
                  <td>{{ inv.po_number || '—' }}</td>
                  <td class="number">{{ inv.grand_total | number: '1.2-2' }}</td>
                  <td>
                    <span class="badge" [class]="inv.payment_status === 'partially_paid' ? 'badge-warning' : 'badge-neutral'">
                      {{ inv.payment_status === 'partially_paid' ? 'ชำระบางส่วน' : 'รอชำระ' }}
                    </span>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="empty-state">
                    {{ pickerLoading() ? 'กำลังโหลดใบแจ้งหนี้...' : 'ไม่มีใบแจ้งหนี้ที่ออกแล้วและรอรับชำระ' }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="form-footer">
          <button type="button" class="button" (click)="closePicker()">ยกเลิก</button>
          <button
            type="button"
            class="button primary"
            [disabled]="pickedInvIds().length !== 1"
            (click)="goCreateFromPicked()"
          >
            ดึงใบแจ้งหนี้มาออกใบเสร็จ ({{ pickedInvIds().length }} ใบ)
          </button>
          <button
            type="button"
            class="button success"
            [disabled]="pickedInvIds().length === 0 || transferring()"
            (click)="openTransferDateBox()"
          >
            Transfer เป็นใบเสร็จ ({{ pickedInvIds().length }} ใบ)
          </button>
        </div>

        @if (transferPanelOpen()) {
          <div class="form-section" style="border-top: 1px solid var(--mh-border); background: var(--mh-surface-subtle, rgba(0,0,0,0.02));">
            <div class="form-grid" style="align-items: end;">
              <label>
                วันที่ที่ต้องการออกใบเสร็จ (Bill Date) *
                <input type="date" [(ngModel)]="transferIssueDate" [disabled]="transferring()" />
              </label>
              <div style="font-size: 12px; color: var(--mh-muted); padding-bottom: 8px;">
                ระบบจะสร้างและออกใบเสร็จแยกตามแต่ละใบแจ้งหนี้ที่เลือก ({{ pickedInvIds().length }} ใบแจ้งหนี้ → {{ pickedInvIds().length }} ใบเสร็จ) โดยใช้วันที่ที่ระบุ
              </div>
            </div>
            <div class="form-footer" style="padding: 12px 0 0; border-top: none;">
              <button type="button" class="button" [disabled]="transferring()" (click)="transferPanelOpen.set(false)">ยกเลิก</button>
              <button
                type="button"
                class="button success"
                [disabled]="!transferIssueDate || transferring()"
                (click)="confirmTransfer()"
              >
                {{ transferring() ? 'กำลัง Transfer...' : 'ยืนยัน Transfer (' + pickedInvIds().length + ' ใบ)' }}
              </button>
            </div>
          </div>
        }
      </section>
    }

    <section class="panel overflow-visible">
      <div class="pmts-filters">
        <div class="pmts-filter-head">
          <div class="pmts-search-row">
            <div class="input-icon">
              <span class="leading-icon"><app-icon name="search" [size]="15" /></span>
              <input
                type="search"
                placeholder="ค้นหาเลขที่ใบเสร็จ, เลขอ้างอิง หรือชื่อลูกค้า..."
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
            สถานะเอกสาร
            <select [ngModel]="status()" (ngModelChange)="status.set($event); applyFilters()">
              <option value="all">ทั้งหมด</option>
              <option value="draft">ฉบับร่าง</option>
              <option value="issued">ออกเอกสารแล้ว</option>
              <option value="cancelled">ยกเลิกแล้ว</option>
            </select>
          </label>
          <label>
            วิธีชำระเงิน
            <select [ngModel]="paymentMethod()" (ngModelChange)="paymentMethod.set($event); applyFilters()">
              <option value="all">ทั้งหมด</option>
              <option value="transfer">เงินโอน</option>
              <option value="cash">เงินสด</option>
              <option value="cheque">เช็คธนาคาร</option>
            </select>
          </label>
          <label>
            ช่วงวันที่
            <app-date-range-picker
              [from]="dateFrom()"
              [to]="dateTo()"
              (rangeChange)="onDateRangeChange($event)"
            />
          </label>
        </div>
      </div>

      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width: 36px;">
                <input
                  type="checkbox"
                  aria-label="เลือกทั้งหมดในหน้านี้"
                  [checked]="allPageSelected()"
                  (change)="toggleSelectAll($event)"
                />
              </th>
              <th [attr.aria-sort]="ariaSort('number')">
                <app-sort-header label="เลขที่เอกสาร" [direction]="sortDirFor('number')" (sort)="toggleSort('number')" />
              </th>
              <th [attr.aria-sort]="ariaSort('issue_date')">
                <app-sort-header label="วันที่ออก" [direction]="sortDirFor('issue_date')" (sort)="toggleSort('issue_date')" />
              </th>
              <th [attr.aria-sort]="ariaSort('payment_date')">
                <app-sort-header label="วันที่รับเงิน" [direction]="sortDirFor('payment_date')" (sort)="toggleSort('payment_date')" />
              </th>
              <th [attr.aria-sort]="ariaSort('customer_name')">
                <app-sort-header label="ลูกค้า" [direction]="sortDirFor('customer_name')" (sort)="toggleSort('customer_name')" />
              </th>
              <th>วิธีชำระ</th>
              <th class="number" [attr.aria-sort]="ariaSort('grand_total')">
                <app-sort-header
                  label="จำนวนเงินทั้งสิ้น"
                  [numeric]="true"
                  [direction]="sortDirFor('grand_total')"
                  (sort)="toggleSort('grand_total')"
                />
              </th>
              <th>สถานะ</th>
              <th class="table-action-column">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            @for (row of items(); track row.id) {
              <tr>
                <td>
                  <input
                    type="checkbox"
                    [attr.aria-label]="'เลือก ' + (row.number || row.draft_ref)"
                    [checked]="isSelected(row.id)"
                    (change)="toggleRow(row.id, $event)"
                  />
                </td>
                <td>
                  <a [routerLink]="['/bills', row.id]" style="font-weight: 600;">
                    {{ row.number || row.draft_ref }}
                  </a>
                </td>
                <td>{{ row.issue_date }}</td>
                <td>{{ row.payment_date }}</td>
                <td>{{ row.customer_name }}</td>
                <td>{{ methodLabel(row.payment_method) }}</td>
                <td class="number" style="font-weight: 600;">{{ row.grand_total | number: '1.2-2' }}</td>
                <td>
                  <span class="badge" [class]="docBadge(row.status)">{{ docLabel(row.status) }}</span>
                </td>
                <td class="table-action-column">
                  <app-row-action-menu
                    [recordLabel]="row.number || row.draft_ref"
                    [actions]="rowActions(row)"
                  />
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="9" class="empty-state">
                  {{ loading() ? 'กำลังโหลดข้อมูล...' : 'ไม่พบข้อมูลใบเสร็จรับเงิน / ใบกำกับภาษี' }}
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
export class BillsListComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  private readonly pdfPreview = inject(PdfPreviewService);
  readonly auth = inject(AuthService);

  readonly items = signal<any[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly pageSize = signal(10);
  readonly loading = signal(false);

  readonly q = signal('');
  readonly status = signal('all');
  readonly paymentMethod = signal('all');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly sortBy = signal('id');
  readonly sortDir = signal<'asc' | 'desc'>('desc');
  readonly selectedIds = signal<number[]>([]);

  readonly pickerOpen = signal(false);
  readonly pickerLoading = signal(false);
  readonly availableInvoices = signal<any[]>([]);
  readonly pickedInvIds = signal<number[]>([]);
  readonly invSearch = signal('');
  readonly transferPanelOpen = signal(false);
  readonly transferring = signal(false);
  transferIssueDate = this.todayLocalIso();

  private todayLocalIso(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private debounceTimer: any;

  readonly filteredAvailableInvoices = computed(() => {
    const term = this.invSearch().trim().toLowerCase();
    const list = this.availableInvoices();
    if (!term) return list;
    return list.filter(
      (i) =>
        String(i.number || '').toLowerCase().includes(term) ||
        String(i.customer_name || '').toLowerCase().includes(term) ||
        String(i.po_number || '').toLowerCase().includes(term),
    );
  });

  readonly activeFilterCount = computed(() => {
    let count = 0;
    if (this.q().trim()) count++;
    if (this.status() !== 'all') count++;
    if (this.paymentMethod() !== 'all') count++;
    if (this.dateFrom() || this.dateTo()) count++;
    return count;
  });

  async ngOnInit(): Promise<void> {
    await this.load();
    if (this.route.snapshot.queryParamMap.get('pick') === '1' && this.auth.canWrite()) {
      await this.openInvoicePicker();
    }
  }

  async openInvoicePicker(): Promise<void> {
    this.pickerOpen.set(true);
    this.pickedInvIds.set([]);
    this.transferPanelOpen.set(false);
    this.transferIssueDate = this.todayLocalIso();
    this.pickerLoading.set(true);
    try {
      const res = await this.api.listInvoices({ status: 'issued', pageSize: 100 });
      this.availableInvoices.set(res.items.filter((inv) => inv.payment_status !== 'paid'));
    } finally {
      this.pickerLoading.set(false);
    }
  }

  closePicker(): void {
    this.pickerOpen.set(false);
    this.transferPanelOpen.set(false);
    this.pickedInvIds.set([]);
  }

  allPickedSelected(): boolean {
    const rows = this.filteredAvailableInvoices();
    return rows.length > 0 && rows.every((inv) => this.pickedInvIds().includes(inv.id));
  }

  togglePickAll(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    const visibleIds = this.filteredAvailableInvoices().map((inv) => inv.id);
    if (checked) {
      this.pickedInvIds.update((list) => [...new Set([...list, ...visibleIds])]);
    } else {
      this.pickedInvIds.update((list) => list.filter((x) => !visibleIds.includes(x)));
    }
  }

  togglePickInvoice(inv: any, ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    if (!checked) {
      this.pickedInvIds.update((list) => list.filter((x) => x !== inv.id));
      if (this.pickedInvIds().length === 0) {
        this.transferPanelOpen.set(false);
      }
      return;
    }
    this.pickedInvIds.update((list) => [...new Set([...list, inv.id])]);
  }

  goCreateFromPicked(): void {
    const ids = this.pickedInvIds();
    if (ids.length !== 1) return;
    void this.router.navigate(['/bills/new'], {
      queryParams: { invoiceIds: ids.join(',') },
    });
  }

  openTransferDateBox(): void {
    if (this.pickedInvIds().length === 0) return;
    this.transferIssueDate = this.todayLocalIso();
    this.transferPanelOpen.set(true);
  }

  async confirmTransfer(): Promise<void> {
    const ids = this.pickedInvIds();
    if (ids.length === 0 || !this.transferIssueDate) return;
    this.transferring.set(true);
    try {
      const res = await this.api.transferBillsFromInvoices({
        invoiceIds: ids,
        issueDate: this.transferIssueDate,
      });
      this.toast.success(`Transfer ใบแจ้งหนี้เป็นใบเสร็จเรียบร้อยแล้ว ${res.count} ใบ`);
      this.closePicker();
      await this.load();
    } catch (err: any) {
      this.toast.error(err?.error?.message || 'ไม่สามารถ Transfer ใบแจ้งหนี้ได้');
    } finally {
      this.transferring.set(false);
    }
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
    this.status.set('all');
    this.paymentMethod.set('all');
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
    if (this.sortBy() !== col) {
      this.sortBy.set(col);
      this.sortDir.set('asc');
    } else if (this.sortDir() === 'asc') {
      this.sortDir.set('desc');
    } else {
      this.sortBy.set('id');
      this.sortDir.set('desc');
    }
    this.page.set(1);
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await this.api.listBills({
        q: this.q().trim(),
        status: this.status(),
        paymentMethod: this.paymentMethod(),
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

  isSelected(id: number): boolean {
    return this.selectedIds().includes(id);
  }

  allPageSelected(): boolean {
    const rows = this.items();
    return rows.length > 0 && rows.every((r) => this.selectedIds().includes(r.id));
  }

  toggleRow(id: number, ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    this.selectedIds.update((list) =>
      checked ? [...new Set([...list, id])] : list.filter((x) => x !== id),
    );
  }

  toggleSelectAll(ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    const pageIds = this.items().map((r) => r.id);
    if (checked) {
      this.selectedIds.update((list) => [...new Set([...list, ...pageIds])]);
    } else {
      this.selectedIds.update((list) => list.filter((x) => !pageIds.includes(x)));
    }
  }

  rowActions(row: any): RowAction[] {
    const actions: RowAction[] = [
      { label: row.status === 'draft' ? 'เปิดดู / แก้ไขร่าง' : 'เปิดดูรายละเอียด', path: ['/bills', String(row.id)] },
    ];
    if (this.auth.canWrite() && row.status === 'issued') {
      actions.push({ label: 'แก้ไขเอกสาร', path: ['/bills', String(row.id)], queryParams: { edit: '1' } });
    }
    actions.push({ label: 'เปิดดูไฟล์ PDF', run: () => void this.openPdf(row) });
    if (this.auth.canWrite()) {
      if (row.status === 'draft') {
        actions.push({ label: 'ออกเอกสารจริง (Issue)', run: () => void this.issueRow(row) });
      }
      if (row.status !== 'cancelled') {
        actions.push({ label: 'ยกเลิกเอกสาร', destructive: true, run: () => void this.cancelRow(row) });
      }
    }
    if (this.auth.isAdmin()) {
      actions.push({ label: 'ลบเอกสาร (ถาวร)', destructive: true, run: () => void this.deleteRow(row) });
    }
    return actions;
  }

  openPdf(row: any): void {
    const docNo = String(row.number || row.draft_ref || 'bill');
    void this.pdfPreview.open({
      title: `ใบเสร็จรับเงิน / ใบกำกับภาษี ${docNo}`,
      filename: `${docNo}.pdf`,
      initialCopy: 'original',
      showCopyToggle: true,
      copyLabels: ['สำเนาสำหรับบัญชี'],
      allCopyLabel: 'ต้นฉบับ + สำเนา (2 ชุด)',
      loadPrintHtml: async (copy) => (await this.api.getBillHtml(row.id, copy)).html,
      loadPdf: (copy) => this.api.getBillPdfBlob(row.id, copy, false),
    });
  }

  async issueRow(row: any): Promise<void> {
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการออกใบเสร็จ / ใบกำกับภาษี?',
        message: 'ระบบจะจัดสรรเลขที่เอกสารจริง อัปเดตยอดรับชำระของใบแจ้งหนี้ที่อ้างอิง และสร้าง PDF ต้นฉบับ+สำเนา',
        confirmLabel: 'ออกเอกสารจริง',
        busyLabel: 'กำลังออกเอกสารและสร้าง PDF...',
      },
      async () => {
        await this.api.issueBill(row.id, `bill-issue-${row.id}-${Date.now()}`);
      },
    );
    if (ok) {
      this.toast.success('ออกใบเสร็จรับเงิน / ใบกำกับภาษีเรียบร้อยแล้ว');
      await this.load();
    }
  }

  async cancelRow(row: any): Promise<void> {
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการยกเลิกใบเสร็จ / ใบกำกับภาษี?',
        message: `ต้องการยกเลิก ${row.number || row.draft_ref} ใช่หรือไม่? ยอดชำระของใบแจ้งหนี้ที่อ้างอิงจะถูกคำนวณกลับอัตโนมัติ`,
        confirmLabel: 'ยืนยันยกเลิก',
        tone: 'danger',
      },
      async () => {
        await this.api.cancelBill(row.id, 'ยกเลิกโดยผู้ใช้งาน');
      },
    );
    if (ok) {
      this.toast.success('ยกเลิกใบเสร็จแล้ว');
      await this.load();
    }
  }

  async deleteRow(row: any): Promise<void> {
    const docLabel = row.number || row.draft_ref;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการลบใบเสร็จถาวร?',
        message: `ต้องการลบเอกสาร ${docLabel} ออกจากระบบถาวรใช่หรือไม่? ยอดชำระของใบแจ้งหนี้ที่อ้างอิงจะถูกคำนวณกลับ และเลขที่เอกสารนี้จะนำกลับมาใช้ซ้ำได้`,
        confirmLabel: 'ลบถาวร',
        tone: 'danger',
      },
      async () => {
        await this.api.deleteBill(row.id);
      },
    );
    if (ok) {
      this.selectedIds.update((list) => list.filter((x) => x !== row.id));
      this.toast.success(`ลบใบเสร็จ ${docLabel} เรียบร้อยแล้ว`);
      await this.load();
    }
  }

  async bulkDeleteSelected(): Promise<void> {
    const ids = [...this.selectedIds()];
    if (ids.length === 0) return;
    const ok = await this.confirm.run(
      {
        title: `ยืนยันการลบใบเสร็จที่เลือก ${ids.length} รายการถาวร?`,
        message:
          'เอกสารถูกนำออกจากระบบถาวร ยอดชำระของใบแจ้งหนี้ที่อ้างอิงจะถูกคำนวณกลับ และเลขที่เอกสารจะนำกลับมาใช้ซ้ำได้',
        confirmLabel: `ลบถาวร (${ids.length} ใบ)`,
        tone: 'danger',
      },
      async () => {
        for (const id of ids) {
          await this.api.deleteBill(id);
        }
      },
    );
    if (ok) {
      this.selectedIds.set([]);
      this.toast.success(`ลบใบเสร็จ ${ids.length} รายการเรียบร้อยแล้ว`);
      await this.load();
    }
  }

  async bulkExportPdf(): Promise<void> {
    try {
      const blob = await this.api.bulkExportBillsZip(this.selectedIds());
      this.api.downloadBlob(blob, 'bills-pdf.zip');
      this.toast.success('ดาวน์โหลดไฟล์ ZIP เรียบร้อยแล้ว');
    } catch {
      this.toast.error('ไม่สามารถส่งออก PDF แบบ ZIP ได้');
    }
  }

  async exportExcel(): Promise<void> {
    try {
      const blob = await this.api.exportBillsExcel({
        q: this.q(),
        status: this.status(),
        paymentMethod: this.paymentMethod(),
        dateFrom: this.dateFrom(),
        dateTo: this.dateTo(),
      });
      this.api.downloadBlob(blob, 'bills.xlsx');
    } catch {
      this.toast.error('ไม่สามารถส่งออก Excel ได้');
    }
  }

  methodLabel(m: string): string {
    if (m === 'cash') return 'เงินสด';
    if (m === 'cheque') return 'เช็คธนาคาร';
    return 'เงินโอน';
  }

  docBadge(status: string): string {
    if (status === 'issued') return 'badge-success';
    if (status === 'cancelled') return 'badge-danger';
    return 'badge-neutral';
  }

  docLabel(status: string): string {
    if (status === 'issued') return 'ออกแล้ว';
    if (status === 'cancelled') return 'ยกเลิก';
    return 'ฉบับร่าง';
  }
}
