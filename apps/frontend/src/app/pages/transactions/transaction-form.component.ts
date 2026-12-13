import { DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ExpenseVatMode, VatMode, calculateTransactionPreview } from '../../core/billing-math';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { IconComponent } from '../../shared/icon.component';
import { SearchableSelectComponent, SelectOption } from '../../shared/searchable-select.component';
import { ToastService } from '../../shared/toast.service';

interface SalesItemRow {
  productId: number | null;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  discount: number;
}

interface ExpenseRow {
  supplierId: number | null;
  supplierName: string;
  expenseDate: string;
  docNo: string;
  description: string;
  payerName: string;
  fundSource: 'central' | 'personal';
  vatMode: ExpenseVatMode;
  vatRate: number;
  amount: number;
  vatEligible: boolean;
  notes: string;
}

@Component({
  selector: 'app-transaction-form',
  standalone: true,
  imports: [FormsModule, RouterLink, DecimalPipe, IconComponent, SearchableSelectComponent],
  template: `
    <div class="edms-form-page">
      <div class="page-heading">
        <div>
          <div style="display: flex; align-items: center; gap: 10px;">
            <h1>{{ refCode() || 'บันทึกรายการซื้อ-ขายใหม่' }}</h1>
            @if (status() !== 'new') {
              <span class="badge" [class]="status() === 'active' ? 'badge-success' : status() === 'draft' ? 'badge-neutral' : 'badge-danger'">
                {{ status() === 'active' ? 'บันทึกแล้ว' : status() === 'draft' ? 'ฉบับร่าง' : 'ยกเลิก' }}
              </span>
            }
          </div>
          <p>บันทึกราคาขายและต้นทุนซื้อ/ค่าใช้จ่ายในที่เดียว เพื่อคำนวณกำไรขั้นต้นและส่งต่อออกใบแจ้งหนี้</p>
        </div>

        <div class="page-actions">
          <a routerLink="/transactions" class="button">กลับหน้ารายการ</a>
          @if (linkedInvoice(); as inv) {
            <a [routerLink]="['/invoices', inv.id]" class="button success">
              <app-icon name="file-text" [size]="16" />
              <span>เปิดใบแจ้งหนี้ ({{ inv.number || inv.draft_ref }})</span>
            </a>
          } @else if (recordId() && auth.canWrite() && status() !== 'cancelled') {
            <button type="button" class="button primary" [disabled]="saving()" (click)="saveAndGenerateInvoice()">
              <app-icon name="file-text" [size]="16" />
              <span>สร้างใบแจ้งหนี้</span>
            </button>
          }
          @if (recordId() && auth.isAdmin()) {
            <button type="button" class="button danger" (click)="deleteRecord()">ลบรายการ</button>
          }
        </div>
      </div>

      <div class="pmts-card-stack">
        <section class="panel overflow-visible">
          <div class="panel-heading">
            <h2>1. ข้อมูลรายการและสถานะจัดส่ง</h2>
          </div>
          <div class="form-section">
            <div class="form-grid-3">
              <div class="span-2">
                <app-searchable-select
                  id="tx-customer"
                  label="ลูกค้า *"
                  placeholder="พิมพ์ชื่อลูกค้าหรือเลขผู้เสียภาษี..."
                  [options]="customerOptions()"
                  [value]="customerId()"
                  [disabled]="isLocked()"
                  (valueChange)="onCustomerChange($event)"
                />
              </div>

              <label>
                วันที่รายการ *
                <input type="date" [ngModel]="transactionDate()" (ngModelChange)="transactionDate.set($event)" [disabled]="isLocked()" />
              </label>

              <label>
                PR / PO Number (อ้างอิงลูกค้า) *
                <input
                  type="text"
                  required
                  [ngModel]="poNumber"
                  (ngModelChange)="onPoChange($event)"
                  placeholder="เช่น PO-2610-1702"
                  [attr.aria-invalid]="poInvalid() ? 'true' : null"
                  [disabled]="isLocked()"
                />
                @if (poInvalid()) {
                  <span class="field-error">กรุณากรอก PR / PO Number</span>
                }
              </label>

              <label>
                สถานะจัดส่งสินค้า
                <select [ngModel]="deliveryStatus()" (ngModelChange)="deliveryStatus.set($event)" [disabled]="isLocked()">
                  <option value="pending">รอดำเนินการ (Pending)</option>
                  <option value="purchased">สั่งซื้อแล้ว (Purchased)</option>
                  <option value="delivered">ส่งสินค้าแล้ว (Delivered)</option>
                  <option value="cancelled">ยกเลิก (Cancelled)</option>
                </select>
              </label>

              <label>
                วันที่ส่งสินค้า
                <input type="date" [(ngModel)]="deliveryDate" [disabled]="isLocked()" />
              </label>
            </div>
          </div>
        </section>

        <section class="panel overflow-visible">
          <div class="panel-heading">
            <h2>2. รายการสินค้าและราคาขาย</h2>
            @if (!isLocked()) {
              <button type="button" class="button compact" (click)="addItem()">
                <app-icon name="plus" [size]="14" />
                <span>เพิ่มรายการขาย</span>
              </button>
            }
          </div>
          <div class="table-scroll" style="overflow-x: auto; overflow-y: visible;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 40px;">#</th>
                  <th style="min-width: 300px;">รายการสินค้า / บริการ *</th>
                  <th style="width: 85px;">จำนวน</th>
                  <th style="width: 80px;">หน่วย</th>
                  <th style="width: 115px;">ราคาขาย/หน่วย</th>
                  <th style="width: 95px;">ส่วนลด</th>
                  <th class="number" style="width: 115px;">รวม (ก่อน VAT)</th>
                  @if (!isLocked()) {
                    <th style="width: 48px;"></th>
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
                        [minDropdownWidth]="360"
                        placeholder="เลือกสินค้า หรือพิมพ์รายการใหม่..."
                        [options]="productOptions()"
                        [value]="row.productId"
                        [text]="row.description"
                        [disabled]="isLocked()"
                        (valueChange)="onProductSelect(i, $event)"
                        (textChange)="updateItem(i, { description: $event })"
                      />
                    </td>
                    <td>
                      <input type="number" min="0" step="1" style="height: 32px; font-size: 12px; text-align: right;"
                        [ngModel]="row.qty" (ngModelChange)="updateItem(i, { qty: +$event })" [disabled]="isLocked()" />
                    </td>
                    <td>
                      <input type="text" style="height: 32px; font-size: 12px;"
                        [ngModel]="row.unit" (ngModelChange)="updateItem(i, { unit: $event })" [disabled]="isLocked()" />
                    </td>
                    <td>
                      <input type="number" min="0" step="0.01" style="height: 32px; font-size: 12px; text-align: right;"
                        [ngModel]="row.unitPrice" (ngModelChange)="updateItem(i, { unitPrice: +$event })" [disabled]="isLocked()" />
                    </td>
                    <td>
                      <input type="number" min="0" step="0.01" style="height: 32px; font-size: 12px; text-align: right;"
                        [ngModel]="row.discount" (ngModelChange)="updateItem(i, { discount: +$event })" [disabled]="isLocked()" />
                    </td>
                    <td class="number" style="font-weight: 600;">{{ preview().sales.lineAmounts[i] | number: '1.2-2' }}</td>
                    @if (!isLocked()) {
                      <td>
                        <button type="button" class="icon-button" aria-label="ลบแถว" [disabled]="items().length <= 1" (click)="removeItem(i)">
                          <app-icon name="x" [size]="15" />
                        </button>
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="form-section" style="border-top: 1px solid var(--mh-border);">
            <div class="form-grid-3">
              <label>
                ประเภทภาษีขาย (VAT)
                <select [ngModel]="vatMode()" (ngModelChange)="vatMode.set($event)" [disabled]="isLocked()">
                  <option value="exclusive">แยกภาษีมูลค่าเพิ่ม (VAT นอก)</option>
                  <option value="inclusive">รวมภาษีมูลค่าเพิ่ม (VAT ใน)</option>
                  <option value="zero">VAT 0%</option>
                  <option value="exempt">ยกเว้นภาษี</option>
                </select>
              </label>
              <label>
                อัตรา VAT ขาย (%)
                <input type="number" step="0.01" min="0" [ngModel]="vatRate()" (ngModelChange)="vatRate.set(+$event)"
                  [disabled]="isLocked() || vatMode() === 'zero' || vatMode() === 'exempt'" />
              </label>
              <label>
                ส่วนลดท้ายบิล (บาท)
                <input type="number" step="0.01" min="0" [ngModel]="invoiceDiscount()" (ngModelChange)="invoiceDiscount.set(+$event)" [disabled]="isLocked()" />
              </label>
            </div>
          </div>
        </section>

        <section class="panel overflow-visible">
          <div class="panel-heading">
            <h2>3. ต้นทุนซื้อและค่าใช้จ่าย (Purchase &amp; Expense)</h2>
            @if (!isLocked()) {
              <button type="button" class="button compact" (click)="addExpense()">
                <app-icon name="plus" [size]="14" />
                <span>เพิ่มรายการต้นทุน</span>
              </button>
            }
          </div>
          <div class="table-scroll" style="overflow-x: auto; overflow-y: visible;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 36px;">#</th>
                  <th style="min-width: 190px;">ผู้ขาย / ร้านค้า</th>
                  <th style="min-width: 180px;">รายละเอียดต้นทุน</th>
                  <th style="width: 110px;">ผู้จ่าย / แหล่งเงิน</th>
                  <th style="width: 135px;">VAT ซื้อ</th>
                  <th style="width: 115px;">ราคาที่กรอก</th>
                  <th class="number" style="width: 95px;">VAT (บาท)</th>
                  <th class="number" style="width: 105px;">รวมจ่ายจริง</th>
                  <th style="width: 66px;">เคลม VAT</th>
                  @if (!isLocked()) {
                    <th style="width: 44px;"></th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (ex of expenses(); track $index; let i = $index) {
                  <tr>
                    <td>{{ i + 1 }}</td>
                    <td>
                      <app-searchable-select
                        [compact]="true"
                        [allowCustom]="true"
                        [minDropdownWidth]="280"
                        placeholder="เลือกผู้ขาย หรือพิมพ์ชื่อร้าน..."
                        [options]="supplierOptions()"
                        [value]="ex.supplierId"
                        [text]="ex.supplierName"
                        [disabled]="isLocked()"
                        (valueChange)="onSupplierSelect(i, $event)"
                        (textChange)="updateExpense(i, { supplierName: $event })"
                      />
                    </td>
                    <td>
                      <input type="text" style="height: 32px; font-size: 12px;" placeholder="ค่าสินค้า / ค่าขนส่ง"
                        [ngModel]="ex.description" (ngModelChange)="updateExpense(i, { description: $event })" [disabled]="isLocked()" />
                    </td>
                    <td>
                      <input type="text" style="height: 32px; font-size: 12px; margin-bottom: 4px;" placeholder="ชื่อผู้จ่าย"
                        [ngModel]="ex.payerName" (ngModelChange)="updateExpense(i, { payerName: $event })" [disabled]="isLocked()" />
                      <select style="height: 28px; font-size: 11px;" [ngModel]="ex.fundSource" (ngModelChange)="updateExpense(i, { fundSource: $event })" [disabled]="isLocked()">
                        <option value="central">กองกลาง</option>
                        <option value="personal">สำรองส่วนตัว</option>
                      </select>
                    </td>
                    <td>
                      <select style="height: 32px; font-size: 12px;" [ngModel]="ex.vatMode" (ngModelChange)="onExpenseVatMode(i, $event)" [disabled]="isLocked()">
                        <option value="none">ไม่มี VAT</option>
                        <option value="exclusive">ไม่รวม VAT (VAT นอก)</option>
                        <option value="inclusive">รวม VAT แล้ว (VAT ใน)</option>
                      </select>
                    </td>
                    <td>
                      <input type="number" min="0" step="0.01" style="height: 32px; font-size: 12px; text-align: right;"
                        [ngModel]="ex.amount" (ngModelChange)="updateExpense(i, { amount: +$event })" [disabled]="isLocked()" />
                    </td>
                    <td class="number">{{ preview().expenseLines[i]?.vatAmount | number: '1.2-2' }}</td>
                    <td class="number" style="font-weight: 600;">{{ preview().expenseLines[i]?.grossAmount | number: '1.2-2' }}</td>
                    <td style="text-align: center;">
                      <input type="checkbox"
                        [checked]="ex.vatEligible"
                        [disabled]="isLocked() || ex.vatMode === 'none'"
                        (change)="updateExpense(i, { vatEligible: $any($event.target).checked })" />
                    </td>
                    @if (!isLocked()) {
                      <td>
                        <button type="button" class="icon-button" aria-label="ลบต้นทุน" (click)="removeExpense(i)">
                          <app-icon name="x" [size]="15" />
                        </button>
                      </td>
                    }
                  </tr>
                } @empty {
                  <tr>
                    <td [attr.colspan]="isLocked() ? 9 : 10" class="empty-state">
                      ยังไม่มีรายการต้นทุน กด "+ เพิ่มรายการต้นทุน" เพื่อบันทึกต้นทุนซื้อหรือค่าขนส่ง
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="panel">
          <div class="form-section">
            <div class="form-grid">
              <label>
                หมายเหตุรายการ
                <textarea rows="5" [(ngModel)]="notes" [disabled]="isLocked()" placeholder="บันทึกเงื่อนไขการซื้อ-ขาย หรือหมายเหตุเพิ่มเติม..."></textarea>
              </label>

              <div class="totals-card">
                <div class="t-row"><span>ยอดขายก่อน VAT</span><span>฿{{ preview().sales.taxableBase | number: '1.2-2' }}</span></div>
                <div class="t-row"><span>VAT ขาย ({{ preview().sales.vatRate }}%)</span><span>฿{{ preview().sales.vatAmount | number: '1.2-2' }}</span></div>
                <div class="t-row"><span>ยอดขายรวม VAT (Invoice)</span><span>฿{{ preview().sales.grandTotal | number: '1.2-2' }}</span></div>
                <hr style="border: 0; border-top: 1px solid var(--mh-border); margin: 4px 0;" />
                <div class="t-row"><span>ต้นทุนจ่ายจริงรวม (Gross)</span><span>฿{{ preview().totalExpenseGross | number: '1.2-2' }}</span></div>
                <div class="t-row"><span>VAT ซื้อที่ใช้เครดิตได้</span><span>฿{{ preview().eligibleInputVat | number: '1.2-2' }}</span></div>
                <div class="t-row"><span>VAT สุทธิ (ขาย − ซื้อ)</span><span>฿{{ preview().netVat | number: '1.2-2' }}</span></div>
                <div class="t-row grand">
                  <span>กำไรขั้นต้น (Margin: {{ preview().profitMargin !== null ? preview().profitMargin + '%' : 'N/A' }})</span>
                  <span [style.color]="preview().grossProfit >= 0 ? 'var(--mh-success)' : 'var(--mh-danger)'">
                    ฿{{ preview().grossProfit | number: '1.2-2' }}
                  </span>
                </div>
              </div>
            </div>
          </div>

          @if (auth.canWrite() && !isLocked()) {
            <div class="form-footer">
              <button type="button" class="button" [disabled]="saving()" (click)="save('draft')">
                บันทึกฉบับร่าง
              </button>
              <button type="button" class="button primary" [disabled]="saving()" (click)="save('active')">
                {{ saving() ? 'กำลังบันทึก...' : 'บันทึกรายการซื้อ-ขาย' }}
              </button>
              @if (!linkedInvoice()) {
                <button type="button" class="button success" [disabled]="saving()" (click)="saveAndGenerateInvoice()">
                  บันทึกและสร้างใบแจ้งหนี้
                </button>
              }
            </div>
          }
        </section>
      </div>
    </div>
  `,
  styles: [
    `
      .totals-card {
        background: var(--mh-surface-muted);
        border: 1px solid var(--mh-border);
        border-radius: 10px;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 6px;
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
        font-size: 15px;
        font-weight: 700;
        color: var(--mh-ink);
      }
    `,
  ],
})
export class TransactionFormComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);

  readonly recordId = signal<number | null>(null);
  readonly refCode = signal('');
  readonly status = signal<'new' | 'draft' | 'active' | 'cancelled'>('new');
  readonly saving = signal(false);
  readonly linkedInvoice = signal<any | null>(null);

  readonly customers = signal<any[]>([]);
  readonly products = signal<any[]>([]);
  readonly suppliers = signal<any[]>([]);

  readonly customerId = signal<number | null>(null);
  readonly transactionDate = signal(new Date().toISOString().slice(0, 10));
  readonly deliveryStatus = signal<'pending' | 'purchased' | 'delivered' | 'cancelled'>('pending');
  deliveryDate = '';
  poNumber = '';
  notes = '';
  readonly poInvalid = signal(false);

  readonly vatMode = signal<VatMode>('exclusive');
  readonly vatRate = signal(7);
  readonly whtRate = signal(0);
  readonly invoiceDiscount = signal(0);

  readonly items = signal<SalesItemRow[]>([
    { productId: null, description: '', qty: 1, unit: 'ชิ้น', unitPrice: 0, discount: 0 },
  ]);

  readonly expenses = signal<ExpenseRow[]>([]);

  readonly isLocked = computed(() => !this.auth.canWrite() || this.status() === 'cancelled');

  readonly customerOptions = computed<SelectOption[]>(() =>
    this.customers().map((c) => ({
      value: c.id,
      label: c.name,
      sublabel: `Tax ID: ${c.tax_id || '-'}`,
    })),
  );

  readonly productOptions = computed<SelectOption[]>(() =>
    this.products().map((p) => ({
      value: p.id,
      label: p.name,
      sublabel: `รหัส ${p.code} · ${Number(p.default_price).toLocaleString()} บาท/${p.unit}`,
    })),
  );

  readonly supplierOptions = computed<SelectOption[]>(() =>
    this.suppliers().map((s) => ({
      value: s.id,
      label: s.name,
      sublabel: s.code || '',
    })),
  );

  readonly preview = computed(() =>
    calculateTransactionPreview({
      items: this.items(),
      expenses: this.expenses(),
      invoiceDiscount: this.invoiceDiscount(),
      vatMode: this.vatMode(),
      vatRate: this.vatRate(),
      whtRate: this.whtRate(),
    }),
  );

  async ngOnInit(): Promise<void> {
    const [custs, prods, sups, company] = await Promise.all([
      this.api.listCustomers(undefined, 'true'),
      this.api.listProducts(undefined, 'true'),
      this.api.listSuppliers(undefined, 'true'),
      this.api.getCompanySettings(),
    ]);
    this.customers.set(custs);
    this.products.set(prods);
    this.suppliers.set(sups);
    this.vatRate.set(Number(company.default_vat_rate ?? 7));

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam && idParam !== 'new') {
      await this.loadExisting(Number(idParam));
    } else if (custs.length > 0) {
      this.customerId.set(custs[0].id);
    }
  }

  private async loadExisting(id: number): Promise<void> {
    const tx = await this.api.getTransaction(id);
    this.recordId.set(tx.id);
    this.refCode.set(tx.ref_code);
    this.status.set(tx.status);
    this.linkedInvoice.set(tx.linkedInvoice || null);
    this.customerId.set(tx.customer_id);
    this.transactionDate.set(tx.transaction_date);
    this.poNumber = tx.po_number || '';
    this.deliveryStatus.set(tx.delivery_status || 'pending');
    this.deliveryDate = tx.delivery_date || '';
    this.notes = tx.notes || '';
    this.vatMode.set(tx.vat_mode || 'exclusive');
    this.vatRate.set(Number(tx.vat_rate ?? 7));
    this.whtRate.set(Number(tx.wht_rate ?? 0));
    this.invoiceDiscount.set(Number(tx.invoice_discount ?? 0));

    this.items.set(
      (tx.items || []).map((it: any) => ({
        productId: it.product_id,
        description: it.description,
        qty: Number(it.qty),
        unit: it.unit || 'ชิ้น',
        unitPrice: Number(it.unit_price),
        discount: Number(it.discount || 0),
      })),
    );

    this.expenses.set(
      (tx.expenses || []).map((ex: any) => ({
        supplierId: ex.supplier_id,
        supplierName: ex.supplier_name || '',
        expenseDate: ex.expense_date || tx.transaction_date,
        docNo: ex.doc_no || '',
        description: ex.description || '',
        payerName: ex.payer_name || '',
        fundSource: ex.fund_source === 'personal' ? 'personal' : 'central',
        vatMode: (ex.vat_mode as ExpenseVatMode) || 'none',
        vatRate: Number(ex.vat_rate ?? 7),
        amount: ex.vat_mode === 'exclusive' ? Number(ex.net_amount || 0) : Number(ex.gross_amount || 0),
        vatEligible: Boolean(ex.vat_eligible),
        notes: ex.notes || '',
      })),
    );
  }

  onCustomerChange(val: string | number | null): void {
    this.customerId.set(val ? Number(val) : null);
  }

  onPoChange(val: string): void {
    this.poNumber = val;
    if (val.trim()) this.poInvalid.set(false);
  }

  onProductSelect(index: number, val: string | number | null): void {
    const prodId = val ? Number(val) : null;
    const prod = this.products().find((p) => p.id === prodId);
    if (!prod) {
      this.updateItem(index, { productId: null });
      return;
    }
    this.updateItem(index, {
      productId: prod.id,
      description: prod.name,
      unit: prod.unit,
      unitPrice: Number(prod.default_price),
    });
  }

  updateItem(index: number, patch: Partial<SalesItemRow>): void {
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

  onSupplierSelect(index: number, val: string | number | null): void {
    const supId = val ? Number(val) : null;
    const sup = this.suppliers().find((s) => s.id === supId);
    if (!sup) {
      this.updateExpense(index, { supplierId: null });
      return;
    }
    this.updateExpense(index, { supplierId: sup.id, supplierName: sup.name });
  }

  onExpenseVatMode(index: number, mode: ExpenseVatMode): void {
    this.updateExpense(index, {
      vatMode: mode,
      vatEligible: mode !== 'none',
    });
  }

  updateExpense(index: number, patch: Partial<ExpenseRow>): void {
    this.expenses.update((list) => list.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  addExpense(): void {
    this.expenses.update((list) => [
      ...list,
      {
        supplierId: null,
        supplierName: '',
        expenseDate: this.transactionDate(),
        docNo: '',
        description: '',
        payerName: '',
        fundSource: 'central',
        vatMode: 'none',
        vatRate: this.vatRate(),
        amount: 0,
        vatEligible: false,
        notes: '',
      },
    ]);
  }

  removeExpense(index: number): void {
    this.expenses.update((list) => list.filter((_, idx) => idx !== index));
  }

  private validate(): boolean {
    if (!this.customerId()) {
      this.toast.error('กรุณาเลือกลูกค้า');
      return false;
    }
    if (!this.poNumber.trim()) {
      this.poInvalid.set(true);
      this.toast.error('กรุณากรอก PR / PO Number');
      return false;
    }
    this.poInvalid.set(false);
    const validItems = this.items().filter((it) => it.description.trim().length > 0);
    if (validItems.length === 0) {
      this.toast.error('กรุณากรอกรายการสินค้าอย่างน้อย 1 รายการ');
      return false;
    }
    return true;
  }

  private buildPayload(status: 'draft' | 'active') {
    return {
      customerId: this.customerId(),
      transactionDate: this.transactionDate(),
      poNumber: this.poNumber.trim(),
      deliveryStatus: this.deliveryStatus(),
      deliveryDate: this.deliveryDate,
      status,
      vatMode: this.vatMode(),
      vatRate: this.vatRate(),
      whtRate: this.whtRate(),
      invoiceDiscount: this.invoiceDiscount(),
      notes: this.notes,
      items: this.items().filter((it) => it.description.trim().length > 0),
      expenses: this.expenses().filter((ex) => ex.description.trim().length > 0 || Number(ex.amount) > 0),
    };
  }

  async save(targetStatus: 'draft' | 'active'): Promise<void> {
    if (!this.validate()) return;
    this.saving.set(true);
    try {
      const payload = this.buildPayload(targetStatus);
      const saved = this.recordId()
        ? await this.api.updateTransaction(this.recordId()!, payload)
        : await this.api.createTransaction(payload);
      await this.loadExisting(saved.id);
      void this.router.navigate(['/transactions', saved.id], { replaceUrl: true });
      this.toast.success(targetStatus === 'draft' ? 'บันทึกฉบับร่างเรียบร้อยแล้ว' : 'บันทึกรายการซื้อ-ขายเรียบร้อยแล้ว');
    } catch (err: any) {
      this.toast.error(err?.error?.message || 'ไม่สามารถบันทึกรายการได้');
    } finally {
      this.saving.set(false);
    }
  }

  async saveAndGenerateInvoice(): Promise<void> {
    if (!this.validate()) return;
    let createdInvoiceId: number | null = null;
    const ok = await this.confirm.run(
      {
        title: 'บันทึกและสร้างใบแจ้งหนี้จากรายการนี้?',
        message: `ระบบจะบันทึกรายการซื้อ-ขายและสร้างร่างใบแจ้งหนี้สำหรับ PO ${this.poNumber.trim()}`,
        confirmLabel: 'สร้างใบแจ้งหนี้',
      },
      async () => {
        this.saving.set(true);
        try {
          const payload = this.buildPayload('active');
          const saved = this.recordId()
            ? await this.api.updateTransaction(this.recordId()!, payload)
            : await this.api.createTransaction(payload);
          const inv = await this.api.generateInvoiceFromTransaction(saved.id);
          createdInvoiceId = inv.id;
        } finally {
          this.saving.set(false);
        }
      },
    );
    if (ok && createdInvoiceId) {
      this.toast.success('สร้างร่างใบแจ้งหนี้เรียบร้อยแล้ว');
      void this.router.navigate(['/invoices', createdInvoiceId]);
    }
  }

  async deleteRecord(): Promise<void> {
    if (!this.recordId()) return;
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันลบรายการซื้อ-ขายถาวร?',
        message: `ต้องการลบ ${this.refCode()} ออกจากระบบถาวรใช่หรือไม่?`,
        confirmLabel: 'ลบถาวร',
        tone: 'danger',
      },
      async () => {
        await this.api.deleteTransaction(this.recordId()!);
      },
    );
    if (ok) {
      this.toast.success(`ลบรายการ ${this.refCode()} เรียบร้อยแล้ว`);
      void this.router.navigate(['/transactions']);
    }
  }
}
