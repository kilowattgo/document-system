import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { IconComponent } from '../../shared/icon.component';
import { ToastService } from '../../shared/toast.service';

@Component({
  selector: 'app-customers',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page-heading">
      <div>
        <h1>ฐานข้อมูลลูกค้า</h1>
        <p>จัดการชื่อ ที่อยู่ เลขประจำตัวผู้เสียภาษี สาขา และเครดิตเทอมสำหรับดึงเข้าเอกสารอัตโนมัติ</p>
      </div>
      @if (auth.canWrite()) {
        <div class="page-actions">
          <label class="button" style="cursor: pointer;">
            <app-icon name="upload" [size]="16" />
            <span>นำเข้าจาก Excel</span>
            <input type="file" accept=".xlsx" class="sr-only" (change)="onImportFile($event)" />
          </label>
          <button type="button" class="button primary" (click)="openForm()">
            <app-icon name="plus" [size]="16" />
            <span>เพิ่มลูกค้าใหม่</span>
          </button>
        </div>
      }
    </div>

    <div class="pmts-card-stack">
      @if (importPreview(); as preview) {
        <section class="panel">
          <div class="panel-heading">
            <h2>ตรวจสอบข้อมูลลูกค้าก่อนนำเข้า ({{ preview.validCount }}/{{ preview.total }} รายการถูกต้อง)</h2>
            <div class="page-actions">
              <button type="button" class="button compact" (click)="importPreview.set(null)">ยกเลิก</button>
              <button
                type="button"
                class="button compact primary"
                [disabled]="preview.validCount === 0"
                (click)="commitImport()"
              >
                ยืนยันนำเข้า {{ preview.validCount }} รายการ
              </button>
            </div>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>แถว</th>
                  <th>รหัส</th>
                  <th>ชื่อลูกค้า</th>
                  <th>เลขผู้เสียภาษี</th>
                  <th>สาขา</th>
                  <th>ผลตรวจ</th>
                </tr>
              </thead>
              <tbody>
                @for (r of preview.rows; track r.rowNumber) {
                  <tr>
                    <td>{{ r.rowNumber }}</td>
                    <td>{{ r.code || 'อัตโนมัติ' }}</td>
                    <td>{{ r.name }}</td>
                    <td>{{ r.taxId }}</td>
                    <td>{{ r.branchType === 'branch' ? 'สาขาที่ ' + r.branchCode : 'สำนักงานใหญ่' }}</td>
                    <td>
                      <span class="badge" [class]="r.valid ? 'badge-success' : 'badge-danger'">
                        {{ r.valid ? 'พร้อมนำเข้า' : r.error }}
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }

      @if (editing(); as form) {
        <section class="panel">
          <div class="panel-heading">
            <h2>{{ form.id ? 'แก้ไขข้อมูลลูกค้า' : 'เพิ่มลูกค้าใหม่' }}</h2>
            <button type="button" class="button compact" (click)="editing.set(null)">ปิด</button>
          </div>
          <form (ngSubmit)="saveCustomer()">
            <div class="form-section">
              <div class="form-grid">
                <label>
                  รหัสลูกค้า
                  <input type="text" name="code" [(ngModel)]="form.code" placeholder="เว้นว่างเพื่อสร้างอัตโนมัติ" />
                </label>
                <label>
                  ชื่อลูกค้า / บริษัท *
                  <input type="text" name="name" [(ngModel)]="form.name" required />
                </label>
                <label class="span-2">
                  ที่อยู่สำหรับออกเอกสาร
                  <textarea name="address" rows="2" [(ngModel)]="form.address"></textarea>
                </label>
                <label>
                  เลขประจำตัวผู้เสียภาษี (13 หลัก)
                  <input type="text" name="taxId" [(ngModel)]="form.taxId" />
                </label>
                <label>
                  เครดิตเทอม (วัน)
                  <input type="number" name="creditTermDays" min="0" [(ngModel)]="form.creditTermDays" />
                </label>
                <label>
                  ประเภทสาขา
                  <select name="branchType" [(ngModel)]="form.branchType">
                    <option value="head_office">สำนักงานใหญ่</option>
                    <option value="branch">สาขา</option>
                  </select>
                </label>
                @if (form.branchType === 'branch') {
                  <label>
                    รหัสสาขาที่
                    <input type="text" name="branchCode" [(ngModel)]="form.branchCode" placeholder="เช่น 00001" />
                  </label>
                }
                <label>
                  ผู้ติดต่อ
                  <input type="text" name="contactName" [(ngModel)]="form.contactName" />
                </label>
                <label>
                  เบอร์โทรศัพท์
                  <input type="tel" name="phone" [(ngModel)]="form.phone" />
                </label>
              </div>
            </div>
            <div class="form-footer">
              <button type="button" class="button" (click)="editing.set(null)">ยกเลิก</button>
              <button type="submit" class="button primary">บันทึกข้อมูลลูกค้า</button>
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
                  placeholder="ค้นหาชื่อลูกค้า, รหัส หรือเลขผู้เสียภาษี..."
                  [ngModel]="searchText()"
                  (ngModelChange)="onSearchInput($event)"
                  (keyup.enter)="load()"
                />
              </div>
              <button type="button" class="button" (click)="load()">ค้นหา</button>
            </div>
            <div class="pmts-filter-summary">
              <select [ngModel]="activeFilter()" (ngModelChange)="activeFilter.set($event); load()" style="width: 150px;">
                <option value="all">ทุกสถานะ</option>
                <option value="true">ใช้งานอยู่</option>
                <option value="false">ปิดใช้งาน</option>
              </select>
            </div>
          </div>
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>รหัส</th>
                <th>ชื่อลูกค้า</th>
                <th>เลขผู้เสียภาษี</th>
                <th>สาขา</th>
                <th class="number">เครดิต (วัน)</th>
                <th>สถานะ</th>
                @if (auth.canWrite()) {
                  <th class="table-action-column">จัดการ</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (c of customers(); track c.id) {
                <tr>
                  <td>{{ c.code }}</td>
                  <td>
                    <div style="font-weight: 600; color: var(--mh-ink);">{{ c.name }}</div>
                    <div style="font-size: 11px; color: var(--mh-muted);">{{ c.address }}</div>
                  </td>
                  <td>{{ c.tax_id || '—' }}</td>
                  <td>{{ c.branch_type === 'branch' ? 'สาขาที่ ' + c.branch_code : 'สำนักงานใหญ่' }}</td>
                  <td class="number">{{ c.credit_term_days }}</td>
                  <td>
                    <span class="badge" [class]="c.active ? 'badge-success' : 'badge-neutral'">
                      {{ c.active ? 'ใช้งาน' : 'ปิดใช้งาน' }}
                    </span>
                  </td>
                  @if (auth.canWrite()) {
                    <td class="table-action-column">
                      <div style="display: inline-flex; gap: 6px;">
                        <button type="button" class="button compact" (click)="openForm(c)">แก้ไข</button>
                        <button
                          type="button"
                          class="button compact"
                          [class.danger]="c.active"
                          (click)="toggleActive(c)"
                        >
                          {{ c.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน' }}
                        </button>
                      </div>
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="empty-state">ไม่พบข้อมูลลูกค้า</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
})
export class CustomersComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);

  readonly customers = signal<any[]>([]);
  readonly searchText = signal('');
  readonly activeFilter = signal('true');
  readonly editing = signal<any | null>(null);
  readonly importPreview = signal<any | null>(null);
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
    this.customers.set(await this.api.listCustomers(this.searchText(), active));
  }

  openForm(c?: any): void {
    if (c) {
      this.editing.set({
        id: c.id,
        code: c.code,
        name: c.name,
        address: c.address,
        taxId: c.tax_id,
        branchType: c.branch_type,
        branchCode: c.branch_code,
        creditTermDays: c.credit_term_days,
        contactName: c.contact_name,
        phone: c.phone,
        email: c.email,
      });
    } else {
      this.editing.set({
        code: '',
        name: '',
        address: '',
        taxId: '',
        branchType: 'head_office',
        branchCode: '',
        creditTermDays: 30,
        contactName: '',
        phone: '',
        email: '',
      });
    }
  }

  async saveCustomer(): Promise<void> {
    const form = this.editing();
    if (!form?.name?.trim()) {
      this.toast.error('กรุณาระบุชื่อลูกค้า');
      return;
    }
    const confirmed = await this.confirm.run(
      {
        title: form.id ? 'ยืนยันการแก้ไขลูกค้า?' : 'ยืนยันการเพิ่มลูกค้าใหม่?',
        message: `ลูกค้า: ${form.name}`,
        confirmLabel: 'บันทึก',
        busyLabel: 'กำลังบันทึก...',
      },
      async () => {
        if (form.id) {
          await this.api.updateCustomer(form.id, form);
        } else {
          await this.api.createCustomer(form);
        }
      },
    );
    if (confirmed) {
      this.toast.success('บันทึกข้อมูลลูกค้าเรียบร้อยแล้ว');
      this.editing.set(null);
      await this.load();
    }
  }

  async toggleActive(c: any): Promise<void> {
    const nextActive = !c.active;
    const confirmed = await this.confirm.run(
      {
        title: nextActive ? 'เปิดใช้งานลูกค้า?' : 'ปิดใช้งานลูกค้า?',
        message: `${c.name}\n(ข้อมูลเอกสารเก่าที่ออกไปแล้วจะยังคงแสดงผลเหมือนเดิม)`,
        confirmLabel: nextActive ? 'เปิดใช้งาน' : 'ปิดใช้งาน',
        tone: nextActive ? 'primary' : 'danger',
      },
      async () => {
        await this.api.updateCustomer(c.id, { active: nextActive });
      },
    );
    if (confirmed) {
      this.toast.success('อัปเดตสถานะลูกค้าเรียบร้อยแล้ว');
      await this.load();
    }
  }

  async onImportFile(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const preview = await this.api.previewCustomerImport(file);
      this.importPreview.set(preview);
    } catch (err: any) {
      this.toast.error(err?.error?.message || 'ไม่สามารถอ่านไฟล์ Excel ได้');
    }
  }

  async commitImport(): Promise<void> {
    const preview = this.importPreview();
    if (!preview) return;
    const confirmed = await this.confirm.run(
      {
        title: 'ยืนยันการนำเข้าลูกค้าจาก Excel?',
        message: `จะนำเข้าข้อมูลลูกค้าที่ถูกต้องจำนวน ${preview.validCount} รายการเข้าสู่ระบบ`,
        confirmLabel: 'นำเข้าข้อมูล',
      },
      async () => {
        await this.api.commitCustomerImport(preview.rows.filter((r: any) => r.valid));
      },
    );
    if (confirmed) {
      this.toast.success('นำเข้าลูกค้าเรียบร้อยแล้ว');
      this.importPreview.set(null);
      await this.load();
    }
  }
}
