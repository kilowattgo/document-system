import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { VatMode, calculateInvoicePreview } from '../../core/billing-math';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { IconComponent } from '../../shared/icon.component';
import { PdfPreviewService } from '../../shared/pdf-preview-modal.service';
import { SearchableSelectComponent, SelectOption } from '../../shared/searchable-select.component';
import { ToastService } from '../../shared/toast.service';

interface ItemRow {
  productId: number | null;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  discount: number;
}

@Component({
  selector: 'app-invoice-form',
  standalone: true,
  imports: [FormsModule, RouterLink, DecimalPipe, IconComponent, SearchableSelectComponent],
  template: `
    <div class="edms-form-page">
      <div class="page-heading">
        <div>
          <div style="display: flex; align-items: center; gap: 10px;">
            <h1>{{ docNumber() || 'สร้างใบแจ้งหนี้ / วางบิล ใหม่' }}</h1>
            @if (status() !== 'new') {
              <span class="badge" [class]="statusBadge()">{{ statusLabel() }}</span>
            }
          </div>
          <p>แบบฟอร์มต้นแบบ ร้าน ทวีศักดิ๋ ฮาร์ทแวร์ (ต้นฉบับสำหรับลูกค้า + สำเนาสำหรับบริษัท 2 ชุด)</p>
        </div>

        <div class="page-actions">
          <a routerLink="/invoices" class="button">กลับหน้ารายการ</a>
          @if (recordId()) {
            <button type="button" class="button" (click)="openPreview()">
              <app-icon name="printer" [size]="16" />
              <span>ตัวอย่าง A4 / พิมพ์</span>
            </button>
            <button type="button" class="button danger" (click)="downloadPdf('all')">
              <app-icon name="file-pdf" [size]="16" />
              <span>บันทึก PDF (3 ชุด)</span>
            </button>
            @if (status() === 'issued' && auth.canWrite() && !editingIssued()) {
              <button type="button" class="button primary" (click)="editingIssued.set(true)">
                <span>แก้ไขเอกสาร</span>
              </button>
            }
            @if (status() === 'issued' && paymentStatus() !== 'paid' && auth.canWrite()) {
              <a [routerLink]="['/bills/new']" [queryParams]="{ invoiceIds: recordId() }" class="button success">
                <app-icon name="receipt" [size]="16" />
                <span>ออกใบเสร็จ / ใบกำกับภาษี</span>
              </a>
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
        <section class="panel overflow-visible">
          <div class="panel-heading">
            <h2>1. ข้อมูลลูกค้าและเอกสาร</h2>
            @if (status() === 'issued' && editingIssued()) {
              <span class="badge badge-warning">กำลังแก้ไขเอกสารที่ออกแล้ว</span>
            } @else if (isLocked() && status() === 'issued') {
              <span class="badge badge-primary">กดปุ่ม "แก้ไขเอกสาร" เพื่อแก้ไขข้อมูล</span>
            }
          </div>
          <div class="form-section">
            <div class="form-grid">
              <div class="span-2">
                <app-searchable-select
                  id="inv-customer"
                  label="นามลูกค้า *"
                  placeholder="พิมพ์ชื่อลูกค้าหรือเลขผู้เสียภาษี..."
                  [options]="customerOptions()"
                  [value]="customerId()"
                  [disabled]="isLocked()"
                  (valueChange)="onCustomerChange($event)"
                />
              </div>

              @if (selectedCustomer(); as cust) {
                <div class="span-2 cust-preview">
                  <div><strong>ที่อยู่:</strong> {{ cust.address || '—' }}</div>
                  <div>
                    <strong>เลขประจำตัวผู้เสียภาษี:</strong> {{ cust.tax_id || '—' }}
                    · <strong>สาขา:</strong> {{ cust.branch_type === 'branch' ? 'สาขาที่ ' + cust.branch_code : 'สำนักงานใหญ่' }}
                  </div>
                </div>
              }

              <label>
                เลขที่เอกสาร (เว้นว่างเพื่อรันอัตโนมัติ)
                <input
                  type="text"
                  [(ngModel)]="customNumber"
                  placeholder="เช่น IV2026120001 (เว้นว่าง = รันอัตโนมัติ)"
                  [disabled]="isLocked()"
                />
              </label>

              <label>
                วันที่เอกสาร *
                <input type="date" [ngModel]="issueDate()" (ngModelChange)="onIssueDateChange($event)" [disabled]="isLocked()" />
              </label>

              <label>
                PO Number (อ้างอิงลูกค้า) *
                <input
                  type="text"
                  required
                  [ngModel]="poNumber"
                  (ngModelChange)="onPoNumberChange($event)"
                  placeholder="เช่น PO-2610-1702"
                  [attr.aria-invalid]="poNumberInvalid() ? 'true' : null"
                  [disabled]="isLocked()"
                />
                @if (poNumberInvalid()) {
                  <span class="field-error">กรุณากรอก PO Number</span>
                }
              </label>

              <label>
                เครดิตเทอม (วัน)
                <input type="number" min="0" [ngModel]="creditTermDays()" (ngModelChange)="onCreditChange($event)" [disabled]="isLocked()" />
              </label>

              <label>
                วันครบกำหนดชำระ
                <input type="date" [(ngModel)]="dueDate" [disabled]="isLocked()" />
              </label>

              <label>
                รอบบิล (YYYY-MM)
                <input type="month" [(ngModel)]="billingPeriod" [disabled]="isLocked()" />
              </label>
            </div>
          </div>
        </section>

        <section class="panel overflow-visible">
          <div class="panel-heading">
            <h2>2. รายการสินค้า / บริการ</h2>
            @if (!isLocked()) {
              <button type="button" class="button compact" (click)="addItem()">
                <app-icon name="plus" [size]="14" />
                <span>เพิ่มรายการ</span>
              </button>
            }
          </div>
          <div class="table-scroll" style="overflow-x: auto; overflow-y: visible;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 44px;">#</th>
                  <th style="min-width: 320px;">รายการสินค้า / บริการ (เลือกจากคลัง หรือพิมพ์เองได้เลย) *</th>
                  <th style="width: 90px;">จำนวน</th>
                  <th style="width: 85px;">หน่วย</th>
                  <th style="width: 120px;">ราคา/หน่วย</th>
                  <th style="width: 100px;">ส่วนลด</th>
                  <th class="number" style="width: 120px;">จำนวนเงิน</th>
                  @if (!isLocked()) {
                    <th style="width: 60px;"></th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of items(); track $index; let i = $index) {
                  <tr>
                    <td>{{ i + 1 }}</td>
                    <td>
                      <app-searchable-select
                        [compact]="true"
                        [allowCustom]="true"
                        [minDropdownWidth]="380"
                        placeholder="พิมพ์รายการสินค้า หรือคลิกเลือกจากคลัง..."
                        [options]="productOptions()"
                        [value]="row.productId"
                        [text]="row.description"
                        [disabled]="isLocked()"
                        (valueChange)="onProductSelect(i, $event)"
                        (textChange)="updateRow(i, { description: $event })"
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        style="height: 32px; font-size: 12px; text-align: right;"
                        [ngModel]="row.qty"
                        (ngModelChange)="updateRow(i, { qty: +$event })"
                        [disabled]="isLocked()"
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        style="height: 32px; font-size: 12px;"
                        [ngModel]="row.unit"
                        (ngModelChange)="updateRow(i, { unit: $event })"
                        [disabled]="isLocked()"
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        style="height: 32px; font-size: 12px; text-align: right;"
                        [ngModel]="row.unitPrice"
                        (ngModelChange)="updateRow(i, { unitPrice: +$event })"
                        [disabled]="isLocked()"
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        style="height: 32px; font-size: 12px; text-align: right;"
                        [ngModel]="row.discount"
                        (ngModelChange)="updateRow(i, { discount: +$event })"
                        [disabled]="isLocked()"
                      />
                    </td>
                    <td class="number" style="font-weight: 600;">
                      {{ previewTotals().lineAmounts[i] | number: '1.2-2' }}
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
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="panel">
          <div class="form-section">
            <div class="form-grid">
              <div class="pmts-card-stack">
                <div class="form-grid">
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
                    หัก ณ ที่จ่าย (%)
                    <select [ngModel]="whtRate()" (ngModelChange)="whtRate.set(+$event)" [disabled]="isLocked()">
                      <option [ngValue]="0">ไม่มี (0%)</option>
                      <option [ngValue]="1">1%</option>
                      <option [ngValue]="2">2%</option>
                      <option [ngValue]="3">3%</option>
                      <option [ngValue]="5">5%</option>
                    </select>
                  </label>
                  <label>
                    ส่วนลดท้ายบิล (บาท)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      [ngModel]="invoiceDiscount()"
                      (ngModelChange)="invoiceDiscount.set(+$event)"
                      [disabled]="isLocked()"
                    />
                  </label>
                </div>

                <label>
                  หมายเหตุท้ายเอกสาร
                  <textarea rows="3" [(ngModel)]="notes" [disabled]="isLocked()"></textarea>
                </label>
              </div>

              <div class="totals-card">
                <div class="t-row"><span>รวมเงิน</span><span>{{ previewTotals().subtotal | number: '1.2-2' }}</span></div>
                @if (previewTotals().taxableBase !== previewTotals().subtotal) {
                  <div class="t-row">
                    <span>ฐานภาษีหลังหักส่วนลด</span>
                    <span>{{ previewTotals().taxableBase | number: '1.2-2' }}</span>
                  </div>
                }
                <div class="t-row">
                  <span>ภาษีมูลค่าเพิ่ม ({{ previewTotals().vatRate }}%)</span>
                  <span>{{ previewTotals().vatAmount | number: '1.2-2' }}</span>
                </div>
                <div class="t-row">
                  <span>รวมเงินทั้งสิ้น</span>
                  <span>{{ previewTotals().grandTotal | number: '1.2-2' }}</span>
                </div>
                <div class="t-row">
                  <span>หัก ณ ที่จ่าย ({{ previewTotals().whtRate }}%)</span>
                  <span>{{ previewTotals().whtAmount | number: '1.2-2' }}</span>
                </div>
                <div class="t-row grand">
                  <span>จำนวนเงินทั้งสิ้น</span>
                  <span>฿{{ previewTotals().netTotal | number: '1.2-2' }}</span>
                </div>
                <div class="baht-preview">ตัวอักษร: ({{ previewTotals().amountInWordsTh }})</div>
              </div>
            </div>
          </div>

          @if (auth.canWrite()) {
            <div class="form-footer">
              @if (status() === 'issued' && editingIssued()) {
                <button type="button" class="button" [disabled]="saving()" (click)="cancelEditIssued()">
                  ยกเลิกการแก้ไข
                </button>
                <button type="button" class="button primary" [disabled]="saving()" (click)="saveIssuedChanges()">
                  {{ saving() ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข' }}
                </button>
              } @else if (!isLocked()) {
                <button type="button" class="button" [disabled]="saving()" (click)="saveDraft()">
                  {{ saving() ? 'กำลังบันทึก...' : 'บันทึกฉบับร่าง' }}
                </button>
                <button type="button" class="button primary" [disabled]="saving()" (click)="saveAndIssue()">
                  บันทึกและออกเอกสารจริง (Issue)
                </button>
              } @else if (status() === 'issued') {
                <button type="button" class="button" (click)="editingIssued.set(true)">แก้ไขเอกสาร</button>
                @if (paymentStatus() !== 'paid') {
                  <button type="button" class="button danger" (click)="cancelDoc()">ยกเลิกใบแจ้งหนี้</button>
                  <a [routerLink]="['/bills/new']" [queryParams]="{ invoiceIds: recordId() }" class="button primary">
                    ไปหน้าออกใบเสร็จ / ใบกำกับภาษี
                  </a>
                }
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
export class InvoiceFormComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  private readonly pdfPreview = inject(PdfPreviewService);
  readonly auth = inject(AuthService);

  readonly recordId = signal<number | null>(null);
  readonly status = signal<'new' | 'draft' | 'issued' | 'cancelled'>('new');
  readonly paymentStatus = signal<'unpaid' | 'partially_paid' | 'paid'>('unpaid');
  readonly docNumber = signal('');
  readonly saving = signal(false);
  readonly editingIssued = signal(false);
  readonly poNumberInvalid = signal(false);

  readonly customers = signal<any[]>([]);
  readonly products = signal<any[]>([]);
  readonly customerId = signal<number | null>(null);
  readonly issueDate = signal(new Date().toISOString().slice(0, 10));
  readonly creditTermDays = signal(30);
  dueDate = '';
  billingPeriod = new Date().toISOString().slice(0, 7);
  customNumber = '';
  poNumber = '';
  notes = '';

  readonly vatMode = signal<VatMode>('exclusive');
  readonly vatRate = signal(7);
  readonly whtRate = signal(0);
  readonly invoiceDiscount = signal(0);

  readonly items = signal<ItemRow[]>([
    { productId: null, description: '', qty: 1, unit: 'ชิ้น', unitPrice: 0, discount: 0 },
  ]);

  readonly isLocked = computed(
    () => !this.auth.canWrite() || this.status() === 'cancelled' || (this.status() === 'issued' && !this.editingIssued()),
  );

  readonly customerOptions = computed<SelectOption[]>(() =>
    this.customers().map((c) => ({
      value: c.id,
      label: c.name,
      sublabel: `Tax ID: ${c.tax_id || '-'} · เครดิต ${c.credit_term_days} วัน`,
    })),
  );

  readonly productOptions = computed<SelectOption[]>(() =>
    this.products().map((p) => ({
      value: p.id,
      label: p.name,
      sublabel: `รหัส ${p.code} · ${Number(p.default_price).toLocaleString()} บาท/${p.unit}`,
    })),
  );

  readonly selectedCustomer = computed(() =>
    this.customers().find((c) => c.id == this.customerId()) ?? null,
  );

  readonly previewTotals = computed(() =>
    calculateInvoicePreview({
      items: this.items(),
      invoiceDiscount: this.invoiceDiscount(),
      vatMode: this.vatMode(),
      vatRate: this.vatRate(),
      whtRate: this.whtRate(),
    }),
  );

  async ngOnInit(): Promise<void> {
    const [custs, prods, company] = await Promise.all([
      this.api.listCustomers(undefined, 'true'),
      this.api.listProducts(undefined, 'true'),
      this.api.getCompanySettings(),
    ]);
    this.customers.set(custs);
    this.products.set(prods);
    this.vatRate.set(Number(company.default_vat_rate ?? 7));
    this.notes = company.default_notes || '';

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam && idParam !== 'new') {
      await this.loadExisting(Number(idParam));
      if (this.route.snapshot.queryParamMap.get('edit') === '1' && this.status() === 'issued' && this.auth.canWrite()) {
        this.editingIssued.set(true);
      }
    } else {
      this.recomputeDueDate();
      if (custs.length > 0) {
        this.onCustomerChange(custs[0].id);
      }
    }
  }

  private async loadExisting(id: number): Promise<void> {
    const inv = await this.api.getInvoice(id);
    this.recordId.set(inv.id);
    this.status.set(inv.status);
    this.paymentStatus.set(inv.payment_status);
    this.docNumber.set(inv.number || inv.draft_ref);
    this.customNumber = inv.number || '';
    this.customerId.set(inv.customer_id);
    this.issueDate.set(inv.issue_date);
    this.creditTermDays.set(inv.credit_term_days);
    this.dueDate = inv.due_date;
    this.billingPeriod = inv.billing_period;
    this.poNumber = inv.po_number || '';
    this.notes = inv.notes || '';
    this.vatMode.set(inv.vat_mode);
    this.vatRate.set(Number(inv.vat_rate));
    this.whtRate.set(Number(inv.wht_rate));
    this.invoiceDiscount.set(Number(inv.invoice_discount));
    this.items.set(
      (inv.items || []).map((it: any) => ({
        productId: it.product_id,
        description: it.description,
        qty: Number(it.qty),
        unit: it.unit,
        unitPrice: Number(it.unit_price),
        discount: Number(it.discount || 0),
      })),
    );
  }

  onCustomerChange(val: string | number | null): void {
    const id = val ? Number(val) : null;
    this.customerId.set(id);
    const cust = this.customers().find((c) => c.id === id);
    if (cust && this.status() !== 'issued') {
      this.creditTermDays.set(Number(cust.credit_term_days ?? 30));
      this.recomputeDueDate();
    }
  }

  onIssueDateChange(val: string): void {
    this.issueDate.set(val);
    this.billingPeriod = val.slice(0, 7);
    this.recomputeDueDate();
  }

  onCreditChange(days: number): void {
    this.creditTermDays.set(Math.max(0, Number(days) || 0));
    this.recomputeDueDate();
  }

  private recomputeDueDate(): void {
    const m = this.issueDate().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    d.setUTCDate(d.getUTCDate() + this.creditTermDays());
    this.dueDate = d.toISOString().slice(0, 10);
  }

  onProductSelect(index: number, val: string | number | null): void {
    const prodId = val ? Number(val) : null;
    const prod = this.products().find((p) => p.id === prodId);
    if (!prod) {
      this.updateRow(index, { productId: null });
      return;
    }
    this.updateRow(index, {
      productId: prod.id,
      description: prod.name,
      unit: prod.unit,
      unitPrice: Number(prod.default_price),
    });
  }

  updateRow(index: number, patch: Partial<ItemRow>): void {
    this.items.update((list) => list.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  addItem(): void {
    this.items.update((list) => [
      ...list,
      { productId: null, description: '', qty: 1, unit: 'ชิ้น', unitPrice: 0, discount: 0 },
    ]);
  }

  removeItem(index: number): void {
    this.items.update((list) => list.filter((_, idx) => idx !== index));
  }

  onPoNumberChange(val: string): void {
    this.poNumber = val;
    if (val.trim()) {
      this.poNumberInvalid.set(false);
    }
  }

  private buildPayload() {
    return {
      customerId: this.customerId(),
      number: this.customNumber.trim(),
      poNumber: this.poNumber.trim(),
      issueDate: this.issueDate(),
      dueDate: this.dueDate,
      creditTermDays: this.creditTermDays(),
      billingPeriod: this.billingPeriod,
      vatMode: this.vatMode(),
      vatRate: this.vatRate(),
      whtRate: this.whtRate(),
      invoiceDiscount: this.invoiceDiscount(),
      notes: this.notes,
      items: this.items().filter((it) => it.description.trim().length > 0),
    };
  }

  private validate(): boolean {
    if (!this.customerId()) {
      this.toast.error('กรุณาเลือกลูกค้า');
      return false;
    }
    if (!this.poNumber.trim()) {
      this.poNumberInvalid.set(true);
      this.toast.error('กรุณากรอก PO Number (อ้างอิงลูกค้า)');
      return false;
    }
    this.poNumberInvalid.set(false);
    const validItems = this.items().filter((it) => it.description.trim().length > 0);
    if (validItems.length === 0) {
      this.toast.error('กรุณากรอกรายการสินค้าอย่างน้อย 1 รายการ');
      return false;
    }
    return true;
  }

  async saveDraft(): Promise<void> {
    if (!this.validate()) return;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการบันทึกร่างใบแจ้งหนี้?',
        message: `ยอดสุทธิ ${this.previewTotals().netTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} บาท`,
        confirmLabel: 'บันทึกร่าง',
      },
      async () => {
        this.saving.set(true);
        try {
          const payload = this.buildPayload();
          const saved = this.recordId()
            ? await this.api.updateInvoice(this.recordId()!, payload)
            : await this.api.createInvoice(payload);
          this.recordId.set(saved.id);
          this.status.set(saved.status);
          this.docNumber.set(saved.number || saved.draft_ref);
          void this.router.navigate(['/invoices', saved.id], { replaceUrl: true });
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
        title: 'ยืนยันบันทึกและออกใบแจ้งหนี้จริง?',
        message:
          'ระบบจะจัดสรรเลขที่เอกสารจริง สร้าง Snapshot และไฟล์ PDF ต้นฉบับ (หลังจากออกแล้วจะไม่สามารถแก้ไขทับได้)',
        confirmLabel: 'ออกเอกสารจริง',
        busyLabel: 'กำลังออกเอกสารและสร้าง PDF...',
      },
      async () => {
        this.saving.set(true);
        try {
          const payload = this.buildPayload();
          const saved = this.recordId()
            ? await this.api.updateInvoice(this.recordId()!, payload)
            : await this.api.createInvoice(payload);
          const issued = await this.api.issueInvoice(saved.id, `inv-${saved.id}-${Date.now()}`);
          await this.loadExisting(issued.id);
          void this.router.navigate(['/invoices', issued.id], { replaceUrl: true });
        } finally {
          this.saving.set(false);
        }
      },
    );
    if (ok) {
      this.toast.success(`ออกใบแจ้งหนี้ ${this.docNumber()} เรียบร้อยแล้ว`);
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
        title: 'ยืนยันบันทึกการแก้ไขใบแจ้งหนี้ที่ออกแล้ว?',
        message: 'ระบบจะอัปเดตข้อมูลเอกสาร ล้างไฟล์ PDF เดิม และสร้างเอกสาร PDF ใหม่ตามข้อมูลล่าสุด',
        confirmLabel: 'บันทึกการแก้ไข',
      },
      async () => {
        this.saving.set(true);
        try {
          const updated = await this.api.updateInvoice(this.recordId()!, this.buildPayload());
          await this.loadExisting(updated.id);
          this.editingIssued.set(false);
        } finally {
          this.saving.set(false);
        }
      },
    );
    if (ok) {
      this.toast.success(`บันทึกการแก้ไขใบแจ้งหนี้ ${this.docNumber()} เรียบร้อยแล้ว`);
    }
  }

  async cancelDoc(): Promise<void> {
    if (!this.recordId()) return;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการยกเลิกใบแจ้งหนี้?',
        message: `ต้องการยกเลิก ${this.docNumber()} ใช่หรือไม่?`,
        confirmLabel: 'ยืนยันยกเลิก',
        tone: 'danger',
      },
      async () => {
        await this.api.cancelInvoice(this.recordId()!, 'ยกเลิกจากหน้าจอเอกสาร');
        await this.loadExisting(this.recordId()!);
      },
    );
    if (ok) this.toast.success('ยกเลิกใบแจ้งหนี้เรียบร้อยแล้ว');
  }

  async deleteDoc(): Promise<void> {
    if (!this.recordId()) return;
    const docLabel = this.docNumber() || `#${this.recordId()}`;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการลบใบแจ้งหนี้ถาวร?',
        message: `ต้องการลบเอกสาร ${docLabel} ออกจากระบบถาวรใช่หรือไม่? เลขที่เอกสารนี้จะสามารถนำกลับมาใช้ซ้ำได้`,
        confirmLabel: 'ลบถาวร',
        tone: 'danger',
      },
      async () => {
        await this.api.deleteInvoice(this.recordId()!);
      },
    );
    if (ok) {
      this.toast.success(`ลบใบแจ้งหนี้ ${docLabel} เรียบร้อยแล้ว`);
      void this.router.navigate(['/invoices']);
    }
  }

  openPreview(): void {
    const id = this.recordId();
    if (!id) return;
    const docNo = this.docNumber() || 'invoice';
    void this.pdfPreview.open({
      title: `ใบแจ้งหนี้ ${docNo}`,
      filename: `${docNo}.pdf`,
      initialCopy: 'original',
      showCopyToggle: true,
      copyLabels: ['สำเนาบริษัท ชุดที่ 1', 'สำเนาบริษัท ชุดที่ 2'],
      allCopyLabel: 'ครบ 3 ชุด (ตามต้นแบบ)',
      loadPrintHtml: async (copy) => (await this.api.getInvoiceHtml(id, copy)).html,
      loadPdf: (copy) => this.api.getInvoicePdfBlob(id, copy, false),
    });
  }

  async downloadPdf(copy: 'all' | 'original'): Promise<void> {
    if (!this.recordId()) return;
    try {
      const { blob, filename } = await this.api.getInvoicePdfBlob(this.recordId()!, copy, true);
      this.api.downloadBlob(blob, filename || `${this.docNumber() || 'invoice'}.pdf`);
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
