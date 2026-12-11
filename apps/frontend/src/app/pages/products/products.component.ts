import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { IconComponent } from '../../shared/icon.component';
import { ToastService } from '../../shared/toast.service';

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [FormsModule, DecimalPipe, IconComponent],
  template: `
    <div class="page-heading">
      <div>
        <h1>สินค้าและบริการ</h1>
        <p>จัดการรหัส ชื่อรายการ หน่วย ราคาขายมาตรฐาน และประเภทภาษี</p>
      </div>
      @if (auth.canWrite()) {
        <div class="page-actions">
          <button type="button" class="button primary" (click)="openForm()">
            <app-icon name="plus" [size]="16" />
            <span>เพิ่มสินค้าใหม่</span>
          </button>
        </div>
      }
    </div>

    <div class="pmts-card-stack">
      @if (editing(); as form) {
        <section class="panel">
          <div class="panel-heading">
            <h2>{{ form.id ? 'แก้ไขสินค้า / บริการ' : 'เพิ่มสินค้า / บริการใหม่' }}</h2>
            <button type="button" class="button compact" (click)="editing.set(null)">ปิด</button>
          </div>
          <form (ngSubmit)="saveProduct()">
            <div class="form-section">
              <div class="form-grid">
                <label>
                  รหัสสินค้า *
                  <input type="text" name="code" [(ngModel)]="form.code" required />
                </label>
                <label>
                  ชื่อสินค้า / รายการแสดงในเอกสาร *
                  <input type="text" name="name" [(ngModel)]="form.name" required />
                </label>
                <label>
                  หน่วย
                  <input type="text" name="unit" [(ngModel)]="form.unit" placeholder="ชิ้น, หลอด, กล่อง" />
                </label>
                <label>
                  ราคา/หน่วย มาตรฐาน (บาท)
                  <input type="number" name="defaultPrice" step="0.01" min="0" [(ngModel)]="form.defaultPrice" />
                </label>
                <label>
                  ประเภทภาษี
                  <select name="taxCategory" [(ngModel)]="form.taxCategory">
                    <option value="vat">มี VAT (7%)</option>
                    <option value="zero">VAT 0%</option>
                    <option value="exempt">ยกเว้นภาษี</option>
                  </select>
                </label>
                <label>
                  รายละเอียดเพิ่มเติม
                  <input type="text" name="description" [(ngModel)]="form.description" />
                </label>
              </div>
            </div>
            <div class="form-footer">
              <button type="button" class="button" (click)="editing.set(null)">ยกเลิก</button>
              <button type="submit" class="button primary">บันทึกข้อมูลสินค้า</button>
            </div>
          </form>
        </section>
      }

      <section class="panel">
        <div class="pmts-filters">
          <div class="pmts-filter-head">
            <div class="pmts-search-row">
              <div class="input-icon">
                <span class="leading-icon"><app-icon name="search" [size]="15" /></span>
                <input
                  type="search"
                  placeholder="ค้นหารหัสหรือชื่อสินค้า..."
                  [ngModel]="searchText()"
                  (ngModelChange)="onSearchInput($event)"
                  (keyup.enter)="load()"
                />
              </div>
              <button type="button" class="button" (click)="load()">ค้นหา</button>
            </div>
            <select [ngModel]="activeFilter()" (ngModelChange)="activeFilter.set($event); load()" style="width: 150px;">
              <option value="all">ทุกสถานะ</option>
              <option value="true">ใช้งานอยู่</option>
              <option value="false">ปิดใช้งาน</option>
            </select>
          </div>
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>รหัส</th>
                <th>ชื่อรายการสินค้า</th>
                <th>หน่วย</th>
                <th class="number">ราคา/หน่วย</th>
                <th>ภาษี</th>
                <th>สถานะ</th>
                @if (auth.canWrite()) {
                  <th class="table-action-column">จัดการ</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (p of products(); track p.id) {
                <tr>
                  <td>{{ p.code }}</td>
                  <td>
                    <div style="font-weight: 600; color: var(--mh-ink);">{{ p.name }}</div>
                    @if (p.description) {
                      <div style="font-size: 11px; color: var(--mh-muted);">{{ p.description }}</div>
                    }
                  </td>
                  <td>{{ p.unit }}</td>
                  <td class="number">{{ p.default_price | number: '1.2-2' }}</td>
                  <td>{{ taxLabel(p.tax_category) }}</td>
                  <td>
                    <span class="badge" [class]="p.active ? 'badge-success' : 'badge-neutral'">
                      {{ p.active ? 'ใช้งาน' : 'ปิดใช้งาน' }}
                    </span>
                  </td>
                  @if (auth.canWrite()) {
                    <td class="table-action-column">
                      <div style="display: inline-flex; gap: 6px;">
                        <button type="button" class="button compact" (click)="openForm(p)">แก้ไข</button>
                        <button
                          type="button"
                          class="button compact"
                          [class.danger]="p.active"
                          (click)="toggleActive(p)"
                        >
                          {{ p.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน' }}
                        </button>
                      </div>
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="empty-state">ไม่พบข้อมูลสินค้า</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
})
export class ProductsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);

  readonly products = signal<any[]>([]);
  readonly searchText = signal('');
  readonly activeFilter = signal('true');
  readonly editing = signal<any | null>(null);
  private debounceTimer: any;

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  onSearchInput(val: string): void {
    this.searchText.set(val);
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.load(), 350);
  }

  async load(): Promise<void> {
    const active = this.activeFilter() === 'all' ? undefined : this.activeFilter();
    this.products.set(await this.api.listProducts(this.searchText(), active));
  }

  openForm(p?: any): void {
    if (p) {
      this.editing.set({
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        unit: p.unit,
        defaultPrice: p.default_price,
        taxCategory: p.tax_category,
      });
    } else {
      this.editing.set({
        code: '',
        name: '',
        description: '',
        unit: 'ชิ้น',
        defaultPrice: 0,
        taxCategory: 'vat',
      });
    }
  }

  async saveProduct(): Promise<void> {
    const form = this.editing();
    if (!form?.code?.trim() || !form?.name?.trim()) {
      this.toast.error('กรุณาระบุรหัสและชื่อสินค้า');
      return;
    }
    const confirmed = await this.confirm.run(
      {
        title: form.id ? 'ยืนยันการแก้ไขสินค้า?' : 'ยืนยันการเพิ่มสินค้าใหม่?',
        message: `${form.code} — ${form.name}`,
        confirmLabel: 'บันทึก',
      },
      async () => {
        if (form.id) {
          await this.api.updateProduct(form.id, form);
        } else {
          await this.api.createProduct(form);
        }
      },
    );
    if (confirmed) {
      this.toast.success('บันทึกข้อมูลสินค้าเรียบร้อยแล้ว');
      this.editing.set(null);
      await this.load();
    }
  }

  async toggleActive(p: any): Promise<void> {
    const nextActive = !p.active;
    const confirmed = await this.confirm.run(
      {
        title: nextActive ? 'เปิดใช้งานสินค้า?' : 'ปิดใช้งานสินค้า?',
        message: `${p.code} — ${p.name}`,
        confirmLabel: nextActive ? 'เปิดใช้งาน' : 'ปิดใช้งาน',
        tone: nextActive ? 'primary' : 'danger',
      },
      async () => {
        await this.api.updateProduct(p.id, { active: nextActive });
      },
    );
    if (confirmed) {
      this.toast.success('อัปเดตสถานะสินค้าเรียบร้อยแล้ว');
      await this.load();
    }
  }

  taxLabel(cat: string): string {
    if (cat === 'zero') return 'VAT 0%';
    if (cat === 'exempt') return 'ยกเว้นภาษี';
    return 'VAT 7%';
  }
}
