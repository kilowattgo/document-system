import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { IconComponent } from '../../shared/icon.component';
import { ToastService } from '../../shared/toast.service';

@Component({
  selector: 'app-suppliers',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page-heading">
      <div>
        <h1>ฐานข้อมูลผู้ขาย (Suppliers)</h1>
        <p>จัดการรายชื่อร้านค้า ซัพพลายเออร์ เลขผู้เสียภาษี และข้อมูลติดต่อสำหรับบันทึกต้นทุนซื้อ</p>
      </div>
      @if (auth.canWrite()) {
        <div class="page-actions">
          <button type="button" class="button primary" (click)="openForm()">
            <app-icon name="plus" [size]="16" />
            <span>เพิ่มผู้ขายใหม่</span>
          </button>
        </div>
      }
    </div>

    <div class="pmts-card-stack">
      @if (editing(); as form) {
        <section class="panel">
          <div class="panel-heading">
            <h2>{{ form.id ? 'แก้ไขข้อมูลผู้ขาย' : 'เพิ่มผู้ขายใหม่' }}</h2>
            <button type="button" class="button compact" (click)="editing.set(null)">ปิด</button>
          </div>
          <form (ngSubmit)="saveSupplier()">
            <div class="form-section">
              <div class="form-grid">
                <label>
                  รหัสผู้ขาย
                  <input type="text" name="code" [(ngModel)]="form.code" placeholder="เว้นว่างเพื่อสร้างอัตโนมัติ" />
                </label>
                <label>
                  ชื่อผู้ขาย / ร้านค้า *
                  <input type="text" name="name" [(ngModel)]="form.name" required />
                </label>
                <label>
                  เลขประจำตัวผู้เสียภาษี
                  <input type="text" name="taxId" [(ngModel)]="form.taxId" />
                </label>
                <label>
                  ผู้ติดต่อ
                  <input type="text" name="contactName" [(ngModel)]="form.contactName" />
                </label>
                <label>
                  เบอร์โทรศัพท์
                  <input type="tel" name="phone" [(ngModel)]="form.phone" />
                </label>
                <label>
                  อีเมล
                  <input type="email" name="email" [(ngModel)]="form.email" />
                </label>
                <label class="span-2">
                  ที่อยู่
                  <textarea name="address" rows="2" [(ngModel)]="form.address"></textarea>
                </label>
              </div>
            </div>
            <div class="form-footer">
              <button type="button" class="button" (click)="editing.set(null)">ยกเลิก</button>
              <button type="submit" class="button primary">บันทึกข้อมูลผู้ขาย</button>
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
                  placeholder="ค้นหาชื่อผู้ขาย, รหัส, เลขผู้เสียภาษี หรือผู้ติดต่อ..."
                  [ngModel]="searchText()"
                  (ngModelChange)="onSearchInput($event)"
                  (keyup.enter)="load()"
                />
              </div>
              <button type="button" class="button" (click)="load()">ค้นหา</button>
            </div>
            <div class="pmts-filter-summary">
              <span>ทั้งหมด {{ rows().length }} รายการ</span>
            </div>
          </div>
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>รหัส</th>
                <th>ชื่อผู้ขาย / ร้านค้า</th>
                <th>เลขผู้เสียภาษี</th>
                <th>ผู้ติดต่อ / โทร</th>
                <th>สถานะ</th>
                @if (auth.canWrite()) {
                  <th class="table-action-column">จัดการ</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (s of rows(); track s.id) {
                <tr>
                  <td style="font-weight: 600;">{{ s.code }}</td>
                  <td>
                    <div style="font-weight: 600;">{{ s.name }}</div>
                    @if (s.address) {
                      <div style="font-size: 11px; color: var(--mh-muted);">{{ s.address }}</div>
                    }
                  </td>
                  <td>{{ s.tax_id || '—' }}</td>
                  <td>{{ s.contact_name || '—' }} {{ s.phone ? '· ' + s.phone : '' }}</td>
                  <td>
                    <span class="badge" [class]="s.active ? 'badge-success' : 'badge-neutral'">
                      {{ s.active ? 'ใช้งาน' : 'ปิดใช้งาน' }}
                    </span>
                  </td>
                  @if (auth.canWrite()) {
                    <td class="table-action-column">
                      <button type="button" class="text-button" (click)="openForm(s)">แก้ไข</button>
                      <button type="button" class="text-button" (click)="toggleActive(s)">
                        {{ s.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน' }}
                      </button>
                      @if (auth.isAdmin()) {
                        <button type="button" class="text-button" style="color: var(--mh-danger);" (click)="removeSupplier(s)">
                          ลบ
                        </button>
                      }
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="auth.canWrite() ? 6 : 5" class="empty-state">
                    {{ loading() ? 'กำลังโหลดข้อมูล...' : 'ยังไม่มีข้อมูลผู้ขาย' }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
})
export class SuppliersComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);

  readonly rows = signal<any[]>([]);
  readonly loading = signal(false);
  readonly searchText = signal('');
  readonly editing = signal<any | null>(null);
  private debounceTimer: any;

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  onSearchInput(val: string): void {
    this.searchText.set(val);
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => void this.load(), 300);
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.rows.set(await this.api.listSuppliers(this.searchText()));
    } finally {
      this.loading.set(false);
    }
  }

  openForm(sup?: any): void {
    if (sup) {
      this.editing.set({
        id: sup.id,
        code: sup.code,
        name: sup.name,
        taxId: sup.tax_id,
        contactName: sup.contact_name,
        phone: sup.phone,
        email: sup.email,
        address: sup.address,
      });
    } else {
      this.editing.set({
        code: '',
        name: '',
        taxId: '',
        contactName: '',
        phone: '',
        email: '',
        address: '',
      });
    }
  }

  async saveSupplier(): Promise<void> {
    const f = this.editing();
    if (!f?.name?.trim()) {
      this.toast.error('กรุณาระบุชื่อผู้ขาย / ร้านค้า');
      return;
    }
    const ok = await this.confirm.run(
      {
        title: f.id ? 'ยืนยันแก้ไขข้อมูลผู้ขาย?' : 'ยืนยันเพิ่มผู้ขายใหม่?',
        message: `ชื่อผู้ขาย: ${f.name}`,
        confirmLabel: 'บันทึก',
      },
      async () => {
        if (f.id) await this.api.updateSupplier(f.id, f);
        else await this.api.createSupplier(f);
      },
    );
    if (ok) {
      this.toast.success('บันทึกข้อมูลผู้ขายเรียบร้อยแล้ว');
      this.editing.set(null);
      await this.load();
    }
  }

  async toggleActive(s: any): Promise<void> {
    await this.api.updateSupplier(s.id, { active: !s.active });
    this.toast.success('อัปเดตสถานะผู้ขายแล้ว');
    await this.load();
  }

  async removeSupplier(s: any): Promise<void> {
    const ok = await this.confirm.run(
      {
        title: 'ยืนยันการลบข้อมูลผู้ขาย?',
        message: `ต้องการลบ "${s.name}" ออกจากระบบถาวรใช่หรือไม่?`,
        confirmLabel: 'ลบถาวร',
        tone: 'danger',
      },
      async () => {
        await this.api.deleteSupplier(s.id);
      },
    );
    if (ok) {
      this.toast.success('ลบผู้ขายเรียบร้อยแล้ว');
      await this.load();
    }
  }
}
