import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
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
  selector: 'app-invoices-list',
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
        <h1>ใบแจ้งหนี้ / วางบิล</h1>
        <p>สร้างร่าง ตรวจสอบตัวอย่าง A4 ออกเลขที่เอกสาร และส่งออก PDF (3 ชุด: ลูกค้า + บริษัท)</p>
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
          @if (auth.canWrite()) {
            <button type="button" class="button" (click)="openBulkDraftModal()">
              <app-icon name="copy" [size]="16" />
              <span>สร้างร่างรอบบิลถัดไป ({{ selectedIds().length }})</span>
            </button>
          }
          @if (auth.isAdmin()) {
            <button type="button" class="button danger" (click)="bulkDeleteSelected()">
              <span>ลบที่เลือก ({{ selectedIds().length }})</span>
            </button>
          }
        }
        @if (auth.canWrite()) {
          <a routerLink="/invoices/new" class="button primary">
            <app-icon name="plus" [size]="16" />
            <span>สร้างใบแจ้งหนี้ใหม่</span>
          </a>
        }
      </div>
    </div>

    @if (bulkModalOpen()) {
      <section class="panel" style="margin-bottom: 16px;">
        <div class="panel-heading">
          <h2>สร้างร่างใบแจ้งหนี้ประจำเดือน ({{ selectedIds().length }} ต้นทาง)</h2>
          <button type="button" class="button compact" (click)="bulkModalOpen.set(false)">ปิด</button>
        </div>
        <div class="form-section">
          <div class="form-grid">
            <label>
              รอบบิลใหม่ (YYYY-MM)
              <input type="month" [(ngModel)]="bulkPeriod" />
            </label>
            <label>
              วันที่เอกสาร
              <input type="date" [(ngModel)]="bulkIssueDate" />
            </label>
          </div>
          <p style="font-size: 12px; color: var(--mh-muted); margin: 10px 0 0;">
            ระบบจะคัดลอกเฉพาะลูกค้าและรายการสินค้า (ไม่คัดลอกเลขเอกสาร/สถานะชำระเดิม) และป้องกันการสร้างซ้ำในรอบบิลเดียวกัน
          </p>
        </div>
        <div class="form-footer">
          <button type="button" class="button" (click)="bulkModalOpen.set(false)">ยกเลิก</button>
          <button type="button" class="button primary" (click)="runBulkDrafts()">สร้างร่างใบแจ้งหนี้</button>
        </div>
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
                placeholder="ค้นหาเลขที่เอกสาร, PO Number หรือชื่อลูกค้า..."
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
            สถานะชำระเงิน
            <select [ngModel]="paymentStatus()" (ngModelChange)="paymentStatus.set($event); applyFilters()">
              <option value="all">ทั้งหมด</option>
              <option value="unpaid">ยังไม่ชำระ</option>
              <option value="partially_paid">ชำระบางส่วน</option>
              <option value="paid">ชำระครบแล้ว</option>
              <option value="overdue">เกินกำหนดชำระ</option>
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
                <app-sort-header label="วันที่" [direction]="sortDirFor('issue_date')" (sort)="toggleSort('issue_date')" />
              </th>
              <th [attr.aria-sort]="ariaSort('customer_name')">
                <app-sort-header label="ลูกค้า" [direction]="sortDirFor('customer_name')" (sort)="toggleSort('customer_name')" />
              </th>
              <th>PO Number</th>
              <th class="number" [attr.aria-sort]="ariaSort('net_total')">
                <app-sort-header
                  label="ยอดสุทธิ"
                  [numeric]="true"
                  [direction]="sortDirFor('net_total')"
                  (sort)="toggleSort('net_total')"
                />
              </th>
              <th>สถานะเอกสาร</th>
              <th>สถานะชำระ</th>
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
                  <a [routerLink]="['/invoices', row.id]" style="font-weight: 600;">
                    {{ row.number || row.draft_ref }}
                  </a>
                </td>
                <td>{{ row.issue_date }}</td>
                <td>{{ row.customer_name }}</td>
                <td>{{ row.po_number || '—' }}</td>
                <td class="number" style="font-weight: 600;">{{ row.net_total | number: '1.2-2' }}</td>
                <td>
                  <span class="badge" [class]="docBadge(row.status)">{{ docLabel(row.status) }}</span>
                </td>
                <td>
                  @if (row.is_overdue) {
                    <span class="badge badge-danger">เกินกำหนด</span>
                  } @else {
                    <span class="badge" [class]="payBadge(row.payment_status)">
                      {{ payLabel(row.payment_status) }}
                    </span>
                  }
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
                  {{ loading() ? 'กำลังโหลดข้อมูล...' : 'ไม่พบข้อมูลใบแจ้งหนี้ที่ตรงกับเงื่อนไข' }}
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
export class InvoicesListComponent implements OnInit {
  private readonly api = inject(ApiService);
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
  readonly paymentStatus = signal('all');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly sortBy = signal('id');
  readonly sortDir = signal<'asc' | 'desc'>('desc');

  readonly selectedIds = signal<number[]>([]);
  readonly bulkModalOpen = signal(false);
  bulkPeriod = new Date().toISOString().slice(0, 7);
  bulkIssueDate = new Date().toISOString().slice(0, 10);

  private debounceTimer: any;

  readonly activeFilterCount = computed(() => {
    let count = 0;
    if (this.q().trim()) count++;
    if (this.status() !== 'all') count++;
    if (this.paymentStatus() !== 'all') count++;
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
    this.status.set('all');
    this.paymentStatus.set('all');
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
      const res = await this.api.listInvoices({
        q: this.q().trim(),
        status: this.status(),
        paymentStatus: this.paymentStatus(),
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
      { label: row.status === 'draft' ? 'เปิดดู / แก้ไขร่าง' : 'เปิดดูรายละเอียด', path: ['/invoices', String(row.id)] },
    ];
    if (this.auth.canWrite() && row.status === 'issued') {
      actions.push({ label: 'แก้ไขเอกสาร', path: ['/invoices', String(row.id)], queryParams: { edit: '1' } });
    }
    actions.push({ label: 'เปิดดูไฟล์ PDF', run: () => void this.openPdf(row) });

    if (this.auth.canWrite()) {
      if (row.status === 'draft') {
        actions.push({ label: 'ออกเอกสารจริง (Issue)', run: () => void this.issueRow(row) });
      }
      if (row.status === 'issued' && row.payment_status !== 'paid') {
        actions.push({
          label: 'สร้างใบเสร็จ / ใบกำกับภาษี',
          path: ['/bills/new'],
          queryParams: { invoiceIds: String(row.id) },
        });
      }
      actions.push({ label: 'คัดลอกเป็นร่างใหม่', run: () => void this.duplicateRow(row) });
      if (row.status !== 'cancelled' && row.payment_status !== 'paid') {
        actions.push({ label: 'ยกเลิกเอกสาร', destructive: true, run: () => void this.cancelRow(row) });
      }
    }
    if (this.auth.isAdmin()) {
      actions.push({ label: 'ลบเอกสาร (ถาวร)', destructive: true, run: () => void this.deleteRow(row) });
    }
    return actions;
  }

  openPdf(row: any): void {
    const docNo = String(row.number || row.draft_ref || 'invoice');
    void this.pdfPreview.open({
      title: `ใบแจ้งหนี้ ${docNo}`,
      filename: `${docNo}.pdf`,
      initialCopy: 'original',
      showCopyToggle: true,
      copyLabels: ['สำเนาบริษัท ชุดที่ 1', 'สำเนาบริษัท ชุดที่ 2'],
      allCopyLabel: 'ครบ 3 ชุด (ตามต้นแบบ)',
      loadPrintHtml: async (copy) => (await this.api.getInvoiceHtml(row.id, copy)).html,
      loadPdf: (copy) => this.api.getInvoicePdfBlob(row.id, copy, false),
    });
  }

  async issueRow(row: any): Promise<void> {
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการออกใบแจ้งหนี้จริง?',
        message: `ระบบจะจัดสรรเลขที่เอกสารถาวรสำหรับ ${row.customer_name} และไม่สามารถแก้ไขทับได้อีก`,
        confirmLabel: 'ออกเอกสารจริง',
        busyLabel: 'กำลังออกเอกสารและสร้าง PDF...',
      },
      async () => {
        await this.api.issueInvoice(row.id, `inv-issue-${row.id}-${Date.now()}`);
      },
    );
    if (ok) {
      this.toast.success('ออกใบแจ้งหนี้เรียบร้อยแล้ว');
      await this.load();
    }
  }

  async duplicateRow(row: any): Promise<void> {
    const ok = await this.confirm.run(
      {
        title: 'คัดลอกใบแจ้งหนี้เป็นร่างใหม่?',
        message: `คัดลอกรายการสินค้าและลูกค้าจาก ${row.number || row.draft_ref} เป็นฉบับร่างใหม่`,
        confirmLabel: 'คัดลอก',
      },
      async () => {
        const dup = await this.api.duplicateInvoice(row.id);
        void this.router.navigate(['/invoices', dup.id]);
      },
    );
    if (ok) {
      this.toast.success('สร้างฉบับร่างใหม่จากการคัดลอกแล้ว');
    }
  }

  async cancelRow(row: any): Promise<void> {
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการยกเลิกใบแจ้งหนี้?',
        message: `ต้องการยกเลิกเอกสาร ${row.number || row.draft_ref} ใช่หรือไม่? เลขที่เอกสารที่ยกเลิกจะไม่ถูกนำมาใช้ซ้ำ`,
        confirmLabel: 'ยืนยันยกเลิก',
        tone: 'danger',
      },
      async () => {
        await this.api.cancelInvoice(row.id, 'ยกเลิกโดยผู้ใช้งาน');
      },
    );
    if (ok) {
      this.toast.success('ยกเลิกใบแจ้งหนี้แล้ว');
      await this.load();
    }
  }

  async deleteRow(row: any): Promise<void> {
    const docLabel = row.number || row.draft_ref;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการลบใบแจ้งหนี้ถาวร?',
        message: `ต้องการลบเอกสาร ${docLabel} ออกจากระบบถาวรใช่หรือไม่? เลขที่เอกสารนี้จะสามารถนำกลับมาใช้ซ้ำได้`,
        confirmLabel: 'ลบถาวร',
        tone: 'danger',
      },
      async () => {
        await this.api.deleteInvoice(row.id);
      },
    );
    if (ok) {
      this.selectedIds.update((list) => list.filter((x) => x !== row.id));
      this.toast.success(`ลบใบแจ้งหนี้ ${docLabel} เรียบร้อยแล้ว`);
      await this.load();
    }
  }

  async bulkDeleteSelected(): Promise<void> {
    const ids = [...this.selectedIds()];
    if (ids.length === 0) return;
    const ok = await this.confirm.run(
      {
        title: `ยืนยันการลบใบแจ้งหนี้ที่เลือก ${ids.length} รายการถาวร?`,
        message: 'เอกสารถูกนำออกจากระบบถาวรและเลขที่เอกสารจะสามารถนำกลับมาใช้ซ้ำได้ (หากไม่มีใบเสร็จค้างอยู่)',
        confirmLabel: `ลบถาวร (${ids.length} ใบ)`,
        tone: 'danger',
      },
      async () => {
        for (const id of ids) {
          await this.api.deleteInvoice(id);
        }
      },
    );
    if (ok) {
      this.selectedIds.set([]);
      this.toast.success(`ลบใบแจ้งหนี้ ${ids.length} รายการเรียบร้อยแล้ว`);
      await this.load();
    }
  }

  openBulkDraftModal(): void {
    this.bulkModalOpen.set(true);
  }

  async runBulkDrafts(): Promise<void> {
    const ids = this.selectedIds();
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันสร้างร่างใบแจ้งหนี้ประจำเดือน?',
        message: `สร้างฉบับร่างสำหรับรอบบิล ${this.bulkPeriod} จากต้นทาง ${ids.length} รายการ`,
        confirmLabel: 'สร้างร่าง',
      },
      async () => {
        const res = await this.api.bulkGenerateDrafts({
          sourceInvoiceIds: ids,
          issueDate: this.bulkIssueDate,
          billingPeriod: this.bulkPeriod,
        });
        this.toast.success(`สร้างสำเร็จ ${res.createdCount} ใบ (ข้าม ${res.skippedCount} ใบ)`);
      },
    );
    if (ok) {
      this.bulkModalOpen.set(false);
      this.selectedIds.set([]);
      await this.load();
    }
  }

  async bulkExportPdf(): Promise<void> {
    try {
      const blob = await this.api.bulkExportInvoicesZip(this.selectedIds());
      this.api.downloadBlob(blob, 'invoices-pdf.zip');
      this.toast.success('ดาวน์โหลดไฟล์ ZIP เรียบร้อยแล้ว');
    } catch {
      this.toast.error('ไม่สามารถส่งออก PDF แบบ ZIP ได้');
    }
  }

  async exportExcel(): Promise<void> {
    try {
      const blob = await this.api.exportInvoicesExcel({
        q: this.q(),
        status: this.status(),
        paymentStatus: this.paymentStatus(),
        dateFrom: this.dateFrom(),
        dateTo: this.dateTo(),
      });
      this.api.downloadBlob(blob, 'invoices.xlsx');
    } catch {
      this.toast.error('ไม่สามารถส่งออก Excel ได้');
    }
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
