import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { VatMode, calculateBillPreview } from '../../core/billing-math';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { IconComponent } from '../../shared/icon.component';
import { PdfPreviewService } from '../../shared/pdf-preview-modal.service';
import { ToastService } from '../../shared/toast.service';

interface BillItemRow {
  invoiceId: number | null;
  invoiceNumber: string;
  invoiceDate: string;
  description: string;
  amount: number;
}

@Component({
  selector: 'app-bill-form',
  standalone: true,
  imports: [FormsModule, RouterLink, DecimalPipe, IconComponent],
  template: `
    <div class="edms-form-page">
      <div class="page-heading">
        <div>
          <div style="display: flex; align-items: center; gap: 10px;">
            <h1>{{ docNumber() || 'ออกใบเสร็จรับเงิน / ใบกำกับภาษี จากใบแจ้งหนี้' }}</h1>
            @if (status() !== 'new') {
              <span class="badge" [class]="statusBadge()">{{ statusLabel() }}</span>
            }
          </div>
          <p>ดึงข้อมูลลูกค้าและรายการจากใบแจ้งหนี้ที่ออกแล้ว (ต้นฉบับสำหรับลูกค้า + สำเนาสำหรับบัญชี)</p>
        </div>

        <div class="page-actions">
          <a routerLink="/bills" class="button">กลับหน้ารายการ</a>
          @if (recordId()) {
            <button type="button" class="button" (click)="openPreview()">
              <app-icon name="printer" [size]="16" />
              <span>ตัวอย่าง A4 / พิมพ์</span>
            </button>
            <button type="button" class="button danger" (click)="downloadPdf('all')">
              <app-icon name="file-pdf" [size]="16" />
              <span>บันทึก PDF (2 ชุด)</span>
            </button>
            @if (status() === 'issued' && auth.canWrite() && !editingIssued()) {
              <button type="button" class="button primary" (click)="editingIssued.set(true)">
                <span>แก้ไขเอกสาร</span>
              </button>
            }
            @if (auth.isAdmin()) {
              <button type="button" class="button danger" (click)="deleteDoc()">
                <span>ลบเอกสาร</span>
              </button>
            }
          }
        </div>
      </div>

      <div class="pmts-card-stack">
        @if (!isLocked() && status() !== 'issued') {
          <section class="panel">
            <div class="panel-heading">
              <h2>1. เลือกใบแจ้งหนี้ที่ต้องการดึงข้อมูล (เฉพาะรายการที่ออกแล้วและรอรับชำระ)</h2>
              <button
                type="button"
                class="button compact primary"
                [disabled]="selectedInvIds().length === 0"
                (click)="pullSelectedInvoices()"
              >
                ดึงรายการที่เลือก ({{ selectedInvIds().length }} ใบ)
              </button>
            </div>
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width: 40px;">เลือก</th>
                    <th>เลขที่ใบแจ้งหนี้</th>
                    <th>วันที่</th>
                    <th>ลูกค้า</th>
                    <th>PO Number</th>
                    <th class="number">ยอดสุทธิ</th>
                    <th>สถานะชำระ</th>
                  </tr>
                </thead>
                <tbody>
                  @for (inv of unpaidInvoices(); track inv.id) {
                    <tr>
                      <td>
                        <input
                          type="checkbox"
                          [checked]="selectedInvIds().includes(inv.id)"
                          (change)="toggleInvPick(inv, $event)"
                        />
                      </td>
                      <td style="font-weight: 600;">{{ inv.number }}</td>
                      <td>{{ inv.issue_date }}</td>
                      <td>{{ inv.customer_name }}</td>
                      <td>{{ inv.po_number || '—' }}</td>
                      <td class="number">{{ inv.grand_total | number: '1.2-2' }}</td>
                      <td>{{ inv.payment_status === 'partially_paid' ? 'ชำระบางส่วน' : 'รอชำระ' }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="7" class="empty-state">ไม่มีใบแจ้งหนี้ที่รอรับชำระ</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        <section class="panel">
          <div class="panel-heading">
            <h2>2. ข้อมูลลูกค้าและวันที่เอกสาร</h2>
            @if (status() === 'issued' && editingIssued()) {
              <span class="badge badge-warning">กำลังแก้ไขเอกสารที่ออกแล้ว</span>
            } @else if (isLocked() && status() === 'issued') {
              <span class="badge badge-primary">กดปุ่ม "แก้ไขเอกสาร" เพื่อแก้ไขข้อมูล</span>
            }
          </div>
          <div class="form-section">
            <div class="form-grid">
              @if (selectedCustomer(); as cust) {
                <div class="span-2 cust-preview">
                  <div><strong>นามลูกค้า:</strong> {{ cust.name }}</div>
                  <div><strong>ที่อยู่:</strong> {{ cust.address || '—' }}</div>
                  <div>
                    <strong>เลขประจำตัวผู้เสียภาษี:</strong> {{ cust.tax_id || '—' }}
                    · <strong>สาขา:</strong> {{ cust.branch_type === 'branch' ? 'สาขาที่ ' + cust.branch_code : 'สำนักงานใหญ่' }}
                  </div>
                </div>
              } @else {
                <div class="span-2 cust-preview" style="color: var(--mh-warning);">
                  กรุณาติ๊กเลือกใบแจ้งหนี้จากตารางด้านบน แล้วกด "ดึงรายการที่เลือก" เพื่อโหลดข้อมูลลูกค้าและรายการสินค้า
                </div>
              }

              <label>
                เลขที่เอกสาร (เว้นว่างเพื่อใช้ตามใบแจ้งหนี้)
                <input
                  type="text"
                  [(ngModel)]="customNumber"
                  [placeholder]="suggestedNumber() ? suggestedNumber() + ' (อัตโนมัติ)' : 'เช่น IV2026120001 (เว้นว่าง = ตามใบแจ้งหนี้)'"
                  [disabled]="isLocked()"
                />
              </label>
              <label>
                วันที่ออกใบเสร็จ / ใบกำกับภาษี *
                <input type="date" [(ngModel)]="issueDate" [disabled]="isLocked()" />
              </label>
              <label>
                วันที่รับชำระเงินจริง *
                <input type="date" [(ngModel)]="paymentDate" [disabled]="isLocked()" />
              </label>
              <label>
                วันที่เกิดจุดรับรู้ภาษี (Tax Point)
                <input type="date" [(ngModel)]="taxPointDate" [disabled]="isLocked()" />
              </label>
              <label>
                เลขอ้างอิงการชำระเงิน (ถ้ามี)
                <input type="text" [(ngModel)]="paymentReference" placeholder="เช่น เลขอ้างอิงสลิปโอน" [disabled]="isLocked()" />
              </label>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-heading">
            <h2>3. รายการที่ดึงจากใบแจ้งหนี้</h2>
            @if (!isLocked()) {
              <button type="button" class="button compact" (click)="addItem()">
                <app-icon name="plus" [size]="14" />
                <span>เพิ่มรายการ</span>
              </button>
            }
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 44px;">#</th>
                  <th style="min-width: 240px;">รายการ</th>
                  <th style="width: 150px;">เลขที่ใบแจ้งหนี้</th>
                  <th style="width: 145px;">วันที่ใบแจ้งหนี้</th>
                  <th class="number" style="width: 140px;">จำนวนเงิน (ก่อน VAT)</th>
                  @if (!isLocked()) {
                    <th style="width: 56px;"></th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of items(); track $index; let i = $index) {
                  <tr>
                    <td>{{ i + 1 }}</td>
                    <td>
                      @if (isLocked()) {
                        {{ row.description }}
                      } @else {
                        <input
                          type="text"
                          style="height: 32px; font-size: 12px;"
                          [ngModel]="row.description"
                          (ngModelChange)="updateRow(i, { description: $event })"
                        />
                      }
                    </td>
                    <td>{{ row.invoiceNumber || '—' }}</td>
                    <td>{{ row.invoiceDate || '—' }}</td>
                    <td class="number">
                      @if (isLocked()) {
                        {{ row.amount | number: '1.2-2' }}
                      } @else {
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          style="height: 32px; font-size: 12px; text-align: right;"
                          [ngModel]="row.amount"
                          (ngModelChange)="updateRowAmount(i, +$event)"
                        />
                      }
                    </td>
                    @if (!isLocked()) {
                      <td>
                        <button
                          type="button"
                          class="icon-button"
                          aria-label="ลบแถว"
                          [disabled]="items().length <= 1"
                          (click)="removeItem(i)"
                        >
                          <app-icon name="x" [size]="15" />
                        </button>
                      </td>
                    }
                  </tr>
                } @empty {
                  <tr>
                    <td [attr.colspan]="isLocked() ? 5 : 6" class="empty-state">ยังไม่ได้ดึงรายการจากใบแจ้งหนี้</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="panel">
          <div class="form-section">
            <div class="form-grid">
              <div class="pmts-card-stack">
                <h2 style="margin: 0; font-size: 15px;">4. วิธีการชำระเงินและภาษี</h2>
                <div class="form-grid">
                  <label>
                    วิธีชำระเงิน *
                    <select [ngModel]="paymentMethod()" (ngModelChange)="paymentMethod.set($event)" [disabled]="isLocked()">
                      <option value="transfer">เงินโอน</option>
                      <option value="cash">เงินสด</option>
                      <option value="cheque">เช็คธนาคาร</option>
                    </select>
                  </label>
                  <label>
                    ประเภทภาษี (VAT)
                    <select [ngModel]="vatMode()" (ngModelChange)="vatMode.set($event)" [disabled]="isLocked()">
                      <option value="exclusive">แยกภาษีมูลค่าเพิ่ม (VAT นอก)</option>
                      <option value="inclusive">รวมภาษีมูลค่าเพิ่ม (VAT ใน)</option>
                      <option value="zero">VAT 0%</option>
                      <option value="exempt">ยกเว้นภาษีมูลค่าเพิ่ม</option>
                    </select>
                  </label>
                  <label>
                    อัตรา VAT (%)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      [ngModel]="vatRate()"
                      (ngModelChange)="vatRate.set(+$event)"
                      [disabled]="isLocked() || vatMode() === 'zero' || vatMode() === 'exempt'"
                    />
                  </label>
                  <label>
                    ภาษีหัก ณ ที่จ่าย (บาท)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      [ngModel]="whtAmount()"
                      (ngModelChange)="whtAmount.set(+$event)"
                      [disabled]="isLocked()"
                    />
                  </label>
                </div>

                @if (paymentMethod() === 'cheque') {
                  <div class="form-grid">
                    <label>
                      เช็คธนาคาร
                      <input type="text" [(ngModel)]="chequeBank" [disabled]="isLocked()" placeholder="เช่น กสิกรไทย" />
                    </label>
                    <label>
                      เลขที่เช็ค
                      <input type="text" [(ngModel)]="chequeNumber" [disabled]="isLocked()" />
                    </label>
                    <label>
                      เช็คลงวันที่
                      <input type="date" [(ngModel)]="chequeDate" [disabled]="isLocked()" />
                    </label>
                  </div>
                }
              </div>

              <div class="totals-card">
                <div class="t-row"><span>รวมเงิน</span><span>{{ previewTotals().subtotal | number: '1.2-2' }}</span></div>
                <div class="t-row">
                  <span>ภาษีมูลค่าเพิ่ม ({{ previewTotals().vatRate }}%)</span>
                  <span>{{ previewTotals().vatAmount | number: '1.2-2' }}</span>
                </div>
                <div class="t-row grand">
                  <span>จำนวนเงินทั้งสิ้น</span>
                  <span>฿{{ previewTotals().grandTotal | number: '1.2-2' }}</span>
                </div>
                @if (previewTotals().whtAmount > 0) {
                  <div class="t-row">
                    <span>ยอดรับเงินสุทธิหลังหัก ณ ที่จ่าย</span>
                    <span>฿{{ previewTotals().netReceivedAmount | number: '1.2-2' }}</span>
                  </div>
                }
                <div class="baht-preview">ตัวอักษร: ({{ previewTotals().amountInWordsTh }})</div>
              </div>
            </div>
          </div>

          @if (auth.canWrite() || (recordId() && auth.isAdmin())) {
            <div class="form-footer">
              @if (status() === 'issued' && editingIssued()) {
                <button type="button" class="button" [disabled]="saving()" (click)="cancelEditIssued()">
                  ยกเลิกการแก้ไข
                </button>
                <button type="button" class="button primary" [disabled]="saving() || items().length === 0" (click)="saveIssuedChanges()">
                  {{ saving() ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข' }}
                </button>
              } @else if (!isLocked()) {
                <button type="button" class="button" [disabled]="saving() || items().length === 0" (click)="saveDraft()">
                  {{ saving() ? 'กำลังบันทึก...' : 'บันทึกฉบับร่าง' }}
                </button>
                <button type="button" class="button primary" [disabled]="saving() || items().length === 0" (click)="saveAndIssue()">
                  บันทึกและออกใบเสร็จจริง (Issue)
                </button>
                @if (recordId() && auth.isAdmin()) {
                  <button type="button" class="button danger" (click)="deleteDoc()">ลบเอกสาร</button>
                }
              } @else if (status() === 'issued') {
                @if (auth.canWrite()) {
                  <button type="button" class="button" (click)="editingIssued.set(true)">แก้ไขเอกสาร</button>
                  <button type="button" class="button danger" (click)="cancelDoc()">ยกเลิกใบเสร็จ</button>
                }
                @if (auth.isAdmin()) {
                  <button type="button" class="button danger" (click)="deleteDoc()">ลบเอกสาร</button>
                }
              } @else if (recordId() && auth.isAdmin()) {
                <button type="button" class="button danger" (click)="deleteDoc()">ลบเอกสาร</button>
              }
            </div>
          }
        </section>
      </div>
    </div>
  `,
  styles: [
    `
      .cust-preview {
        padding: 10px 14px;
        border-radius: 6px;
        background: var(--mh-surface-muted);
        border: 1px solid var(--mh-border);
        font-size: 12px;
        color: var(--mh-ink-soft);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .totals-card {
        background: var(--mh-surface-muted);
        border: 1px solid var(--mh-border);
        border-radius: 8px;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        justify-content: center;
      }
      .t-row {
        display: flex;
        justify-content: space-between;
        font-size: 13px;
        color: var(--mh-ink-soft);
        font-variant-numeric: tabular-nums;
      }
      .t-row.grand {
        border-top: 1px solid var(--mh-border-strong);
        padding-top: 8px;
        margin-top: 4px;
        font-size: 16px;
        font-weight: 700;
        color: var(--mh-ink);
      }
      .baht-preview {
        margin-top: 4px;
        padding: 8px 10px;
        border-radius: 6px;
        background: var(--mh-primary-soft);
        color: var(--mh-primary-dark);
        font-size: 12px;
        font-weight: 600;
        text-align: center;
      }
    `,
  ],
})
export class BillFormComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  private readonly pdfPreview = inject(PdfPreviewService);
  readonly auth = inject(AuthService);

  readonly recordId = signal<number | null>(null);
  readonly status = signal<'new' | 'draft' | 'issued' | 'cancelled'>('new');
  readonly docNumber = signal('');
  readonly saving = signal(false);
  readonly editingIssued = signal(false);

  readonly customers = signal<any[]>([]);
  readonly customerId = signal<number | null>(null);
  readonly unpaidInvoices = signal<any[]>([]);
  readonly selectedInvIds = signal<number[]>([]);

  issueDate = new Date().toISOString().slice(0, 10);
  paymentDate = new Date().toISOString().slice(0, 10);
  taxPointDate = new Date().toISOString().slice(0, 10);
  customNumber = '';
  paymentReference = '';
  chequeBank = '';
  chequeNumber = '';
  chequeDate = '';

  readonly paymentMethod = signal<'cash' | 'transfer' | 'cheque'>('transfer');
  readonly vatMode = signal<VatMode>('exclusive');
  readonly vatRate = signal(7);
  readonly whtAmount = signal(0);

  readonly items = signal<BillItemRow[]>([]);

  readonly isLocked = computed(
    () => !this.auth.canWrite() || this.status() === 'cancelled' || (this.status() === 'issued' && !this.editingIssued()),
  );

  readonly selectedCustomer = computed(() =>
    this.customers().find((c) => c.id == this.customerId()) ?? null,
  );

  readonly suggestedNumber = computed(() => this.items().find((it) => it.invoiceNumber)?.invoiceNumber || '');

  readonly previewTotals = computed(() =>
    calculateBillPreview({
      items: this.items(),
      vatMode: this.vatMode(),
      vatRate: this.vatRate(),
      whtAmount: this.whtAmount(),
    }),
  );

  async ngOnInit(): Promise<void> {
    const [custs, company] = await Promise.all([
      this.api.listCustomers(undefined, 'true'),
      this.api.getCompanySettings(),
    ]);
    this.customers.set(custs);
    this.vatRate.set(Number(company.default_vat_rate ?? 7));

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam && idParam !== 'new') {
      await this.loadExisting(Number(idParam));
      if (this.route.snapshot.queryParamMap.get('edit') === '1' && this.status() === 'issued' && this.auth.canWrite()) {
        this.editingIssued.set(true);
      }
      return;
    }

    await this.loadUnpaidInvoices();

    const invIdsQuery = this.route.snapshot.queryParamMap.get('invoiceIds');
    if (invIdsQuery) {
      const ids = invIdsQuery
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((x) => Number.isFinite(x) && x > 0);
      if (ids.length > 0) {
        await this.prefillFromInvoices(ids);
      }
    }
  }

  private async loadUnpaidInvoices(): Promise<void> {
    const res = await this.api.listInvoices({ status: 'issued', pageSize: 100 });
    this.unpaidInvoices.set(res.items.filter((inv) => inv.payment_status !== 'paid'));
  }

  private async loadExisting(id: number): Promise<void> {
    const b = await this.api.getBill(id);
    this.recordId.set(b.id);
    this.status.set(b.status);
    this.docNumber.set(b.number || b.draft_ref);
    this.customNumber = b.number || '';
    this.customerId.set(b.customer_id);
    this.issueDate = b.issue_date;
    this.paymentDate = b.payment_date;
    this.taxPointDate = b.tax_point_date;
    this.paymentReference = b.payment_reference || '';
    this.paymentMethod.set(b.payment_method);
    this.chequeBank = b.cheque_bank || '';
    this.chequeNumber = b.cheque_number || '';
    this.chequeDate = b.cheque_date || '';
    this.vatMode.set(b.vat_mode);
    this.vatRate.set(Number(b.vat_rate));
    this.whtAmount.set(Number(b.wht_amount || 0));
    this.items.set(
      (b.items || []).map((it: any) => ({
        invoiceId: it.invoice_id,
        invoiceNumber: it.invoice_number || '',
        invoiceDate: it.invoice_date || '',
        description: it.description,
        amount: Number(it.amount),
      })),
    );
    if (b.status === 'draft') {
      await this.loadUnpaidInvoices();
      const linkedIds = [...new Set((b.items || []).map((it: any) => it.invoice_id).filter(Boolean))] as number[];
      this.selectedInvIds.set(linkedIds);
    }
  }

  private async prefillFromInvoices(ids: number[]): Promise<void> {
    const loaded = await Promise.all(ids.map((id) => this.api.getInvoice(id)));
    const first = loaded[0];
    if (!first) return;
    this.customerId.set(first.customer_id);
    this.selectedInvIds.set(ids);
    this.vatMode.set(first.vat_mode);
    this.vatRate.set(Number(first.vat_rate));
    this.whtAmount.set(loaded.reduce((sum, inv) => sum + Number(inv.wht_amount || 0), 0));
    const rows: BillItemRow[] = [];
    for (const inv of loaded) {
      for (const it of inv.items || []) {
        rows.push({
          invoiceId: inv.id,
          invoiceNumber: inv.number || inv.draft_ref,
          invoiceDate: inv.issue_date,
          description: it.description,
          amount: Number(it.amount),
        });
      }
    }
    this.items.set(rows);
  }

  toggleInvPick(inv: any, ev: Event): void {
    const checked = (ev.target as HTMLInputElement).checked;
    if (!checked) {
      this.selectedInvIds.update((list) => list.filter((x) => x !== inv.id));
      return;
    }
    const existingIds = this.selectedInvIds();
    if (existingIds.length > 0) {
      const first = this.unpaidInvoices().find((i) => i.id === existingIds[0]);
      if (first && first.customer_id !== inv.customer_id) {
        (ev.target as HTMLInputElement).checked = false;
        this.toast.error('ใบแจ้งหนี้ที่รวมออกใบเสร็จเดียวกันต้องเป็นของลูกค้ารายเดียวกัน');
        return;
      }
    }
    this.selectedInvIds.update((list) => [...new Set([...list, inv.id])]);
  }

  async pullSelectedInvoices(): Promise<void> {
    const ids = this.selectedInvIds();
    if (ids.length === 0) return;
    await this.prefillFromInvoices(ids);
    this.toast.success(`ดึงรายการจากใบแจ้งหนี้ ${ids.length} ใบเรียบร้อยแล้ว`);
  }

  updateRow(index: number, patch: Partial<BillItemRow>): void {
    this.items.update((list) => list.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  updateRowAmount(index: number, amount: number): void {
    this.updateRow(index, { amount });
  }

  addItem(): void {
    const first = this.items()[0];
    this.items.update((list) => [
      ...list,
      {
        invoiceId: first?.invoiceId ?? null,
        invoiceNumber: first?.invoiceNumber ?? '',
        invoiceDate: first?.invoiceDate ?? '',
        description: '',
        amount: 0,
      },
    ]);
  }

  removeItem(index: number): void {
    this.items.update((list) => list.filter((_, idx) => idx !== index));
  }

  private buildPayload() {
    const net = this.previewTotals().netReceivedAmount;
    const method = this.paymentMethod();
    return {
      customerId: this.customerId(),
      number: this.customNumber.trim(),
      issueDate: this.issueDate,
      paymentDate: this.paymentDate,
      taxPointDate: this.taxPointDate,
      vatMode: this.vatMode(),
      vatRate: this.vatRate(),
      whtAmount: this.whtAmount(),
      paymentMethod: method,
      cashAmount: method === 'cash' ? net : 0,
      transferAmount: method === 'transfer' ? net : 0,
      chequeBank: this.chequeBank,
      chequeNumber: this.chequeNumber,
      chequeDate: this.chequeDate,
      chequeAmount: method === 'cheque' ? net : 0,
      paymentReference: this.paymentReference,
      items: this.items().filter((it) => it.description.trim().length > 0),
    };
  }

  private validate(): boolean {
    if (!this.customerId() || this.items().length === 0) {
      this.toast.error('กรุณาเลือกและดึงข้อมูลจากใบแจ้งหนี้อย่างน้อย 1 ใบ');
      return false;
    }
    return true;
  }

  async saveDraft(): Promise<void> {
    if (!this.validate()) return;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการบันทึกร่างใบเสร็จรับเงิน / ใบกำกับภาษี?',
        message: `ยอดรวมทั้งสิ้น ${this.previewTotals().grandTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} บาท`,
        confirmLabel: 'บันทึกร่าง',
      },
      async () => {
        this.saving.set(true);
        try {
          const payload = this.buildPayload();
          const saved = this.recordId()
            ? await this.api.updateBill(this.recordId()!, payload)
            : await this.api.createBill(payload);
          this.recordId.set(saved.id);
          this.status.set(saved.status);
          this.docNumber.set(saved.number || saved.draft_ref);
          void this.router.navigate(['/bills', saved.id], { replaceUrl: true });
        } finally {
          this.saving.set(false);
        }
      },
    );
    if (ok) {
      this.toast.success('บันทึกฉบับร่างเรียบร้อยแล้ว');
    }
  }

  async saveAndIssue(): Promise<void> {
    if (!this.validate()) return;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันบันทึกและออกใบเสร็จ / ใบกำกับภาษี?',
        message:
          'ระบบจะจัดสรรเลขที่เอกสารจริง อัปเดตสถานะการชำระเงินของใบแจ้งหนี้ที่อ้างอิง และสร้าง PDF ต้นฉบับ+สำเนา',
        confirmLabel: 'ออกเอกสารจริง',
        busyLabel: 'กำลังออกเอกสารและสร้าง PDF...',
      },
      async () => {
        this.saving.set(true);
        try {
          const payload = this.buildPayload();
          const saved = this.recordId()
            ? await this.api.updateBill(this.recordId()!, payload)
            : await this.api.createBill(payload);
          const issued = await this.api.issueBill(saved.id, `bill-${saved.id}-${Date.now()}`);
          await this.loadExisting(issued.id);
          void this.router.navigate(['/bills', issued.id], { replaceUrl: true });
        } finally {
          this.saving.set(false);
        }
      },
    );
    if (ok) {
      this.toast.success(`ออกใบเสร็จ ${this.docNumber()} เรียบร้อยแล้ว`);
      this.openPreview();
    }
  }

  async cancelEditIssued(): Promise<void> {
    if (!this.recordId()) return;
    await this.loadExisting(this.recordId()!);
    this.editingIssued.set(false);
  }

  async saveIssuedChanges(): Promise<void> {
    if (!this.recordId() || !this.validate()) return;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันบันทึกการแก้ไขใบเสร็จ / ใบกำกับภาษีที่ออกแล้ว?',
        message: 'ระบบจะอัปเดตข้อมูลเอกสาร คำนวณยอดชำระใบแจ้งหนี้อ้างอิงใหม่ ล้างไฟล์ PDF เดิม และสร้างเอกสารใหม่',
        confirmLabel: 'บันทึกการแก้ไข',
      },
      async () => {
        this.saving.set(true);
        try {
          const updated = await this.api.updateBill(this.recordId()!, this.buildPayload());
          await this.loadExisting(updated.id);
          this.editingIssued.set(false);
        } finally {
          this.saving.set(false);
        }
      },
    );
    if (ok) {
      this.toast.success(`บันทึกการแก้ไขใบเสร็จ ${this.docNumber()} เรียบร้อยแล้ว`);
    }
  }

  async cancelDoc(): Promise<void> {
    if (!this.recordId()) return;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการยกเลิกใบเสร็จ / ใบกำกับภาษี?',
        message: `ต้องการยกเลิก ${this.docNumber()} ใช่หรือไม่? ยอดชำระของใบแจ้งหนี้ที่อ้างอิงจะถูกคำนวณกลับ`,
        confirmLabel: 'ยืนยันยกเลิก',
        tone: 'danger',
      },
      async () => {
        await this.api.cancelBill(this.recordId()!, 'ยกเลิกจากหน้าจอเอกสาร');
        await this.loadExisting(this.recordId()!);
      },
    );
    if (ok) this.toast.success('ยกเลิกใบเสร็จเรียบร้อยแล้ว');
  }

  async deleteDoc(): Promise<void> {
    if (!this.recordId()) return;
    const docLabel = this.docNumber() || `#${this.recordId()}`;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการลบใบเสร็จถาวร?',
        message: `ต้องการลบเอกสาร ${docLabel} ออกจากระบบถาวรใช่หรือไม่? ยอดชำระของใบแจ้งหนี้ที่อ้างอิงจะถูกคำนวณกลับ และเลขที่เอกสารนี้จะนำกลับมาใช้ซ้ำได้`,
        confirmLabel: 'ลบถาวร',
        tone: 'danger',
      },
      async () => {
        await this.api.deleteBill(this.recordId()!);
      },
    );
    if (ok) {
      this.toast.success(`ลบใบเสร็จ ${docLabel} เรียบร้อยแล้ว`);
      void this.router.navigate(['/bills']);
    }
  }

  openPreview(): void {
    const id = this.recordId();
    if (!id) return;
    const docNo = this.docNumber() || 'bill';
    void this.pdfPreview.open({
      title: `ใบเสร็จรับเงิน / ใบกำกับภาษี ${docNo}`,
      filename: `${docNo}.pdf`,
      initialCopy: 'original',
      showCopyToggle: true,
      copyLabels: ['สำเนาสำหรับบัญชี'],
      allCopyLabel: 'ต้นฉบับ + สำเนา (2 ชุด)',
      loadPrintHtml: async (copy) => (await this.api.getBillHtml(id, copy)).html,
      loadPdf: (copy) => this.api.getBillPdfBlob(id, copy, false),
    });
  }

  async downloadPdf(copy: 'all' | 'original'): Promise<void> {
    if (!this.recordId()) return;
    try {
      const { blob, filename } = await this.api.getBillPdfBlob(this.recordId()!, copy, true);
      this.api.downloadBlob(blob, filename || `${this.docNumber() || 'bill'}.pdf`);
    } catch {
      this.toast.error('ไม่สามารถสร้างไฟล์ PDF ได้');
    }
  }

  statusBadge(): string {
    if (this.status() === 'issued') return 'badge-success';
    if (this.status() === 'cancelled') return 'badge-danger';
    return 'badge-neutral';
  }

  statusLabel(): string {
    if (this.status() === 'issued') return 'ออกเอกสารแล้ว';
    if (this.status() === 'cancelled') return 'ยกเลิกแล้ว';
    return 'ฉบับร่าง';
  }
}
