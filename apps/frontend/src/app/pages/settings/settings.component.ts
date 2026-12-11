import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ConfirmationDialogService } from '../../shared/confirmation-dialog.service';
import { ToastService } from '../../shared/toast.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <div class="page-heading">
      <div>
        <h1>ตั้งค่าระบบและประวัติการใช้งาน</h1>
        <p>ข้อมูลร้าน/บริษัท โลโก้ ลายเซ็น รูปแบบเลขเอกสาร และผู้ใช้งาน</p>
      </div>
    </div>

    <div class="pmts-card-stack">
      @if (company(); as comp) {
        <section class="panel">
          <div class="panel-heading">
            <h2>ข้อมูลบริษัทและเอกสาร (สำหรับหัวกระดาษ PDF)</h2>
          </div>
          <form (ngSubmit)="saveCompany()">
            <div class="form-section">
              <div class="form-grid">
                <label>
                  ชื่อบริษัท / ร้าน (ภาษาไทย)
                  <input type="text" name="nameTh" [(ngModel)]="comp.nameTh" [disabled]="!auth.isAdmin()" />
                </label>
                <label>
                  ชื่อบริษัท / ร้าน (ภาษาอังกฤษ)
                  <input type="text" name="nameEn" [(ngModel)]="comp.nameEn" [disabled]="!auth.isAdmin()" />
                </label>
                <label class="span-2">
                  ที่อยู่
                  <textarea name="address" rows="2" [(ngModel)]="comp.address" [disabled]="!auth.isAdmin()"></textarea>
                </label>
                <label>
                  เลขประจำตัวผู้เสียภาษี
                  <input type="text" name="taxId" [(ngModel)]="comp.taxId" [disabled]="!auth.isAdmin()" />
                </label>
                <label>
                  สาขา
                  <input type="text" name="branch" [(ngModel)]="comp.branch" [disabled]="!auth.isAdmin()" />
                </label>
                <label>
                  เบอร์โทรศัพท์
                  <input type="text" name="tel" [(ngModel)]="comp.tel" [disabled]="!auth.isAdmin()" />
                </label>
                <label>
                  อีเมล
                  <input type="email" name="email" [(ngModel)]="comp.email" [disabled]="!auth.isAdmin()" />
                </label>
                <label>
                  Prefix เลขใบแจ้งหนี้ (เช่น IV)
                  <input type="text" name="invoicePrefix" [(ngModel)]="comp.invoicePrefix" [disabled]="!auth.isAdmin()" />
                </label>
                <label>
                  Prefix เลขใบเสร็จ / ใบกำกับภาษี (เช่น RE)
                  <input type="text" name="billPrefix" [(ngModel)]="comp.billPrefix" [disabled]="!auth.isAdmin()" />
                </label>
                <label>
                  อัตรา VAT เริ่มต้น (%)
                  <input
                    type="number"
                    step="0.01"
                    name="defaultVatRate"
                    [(ngModel)]="comp.defaultVatRate"
                    [disabled]="!auth.isAdmin()"
                  />
                </label>
                <label class="span-2">
                  หมายเหตุเริ่มต้นในใบแจ้งหนี้
                  <textarea
                    name="defaultNotes"
                    rows="3"
                    [(ngModel)]="comp.defaultNotes"
                    [disabled]="!auth.isAdmin()"
                  ></textarea>
                </label>
                <div>
                  <div style="font-size: 12px; font-weight: 600; margin-bottom: 6px;">โลโก้บริษัท</div>
                  @if (comp.logoDataUrl) {
                    <img
                      [src]="comp.logoDataUrl"
                      alt="Logo"
                      style="max-height: 64px; border: 1px solid var(--mh-border); padding: 4px; border-radius: 6px; background: #fff;"
                    />
                  }
                  @if (auth.isAdmin()) {
                    <div style="margin-top: 6px;">
                      <input type="file" accept="image/png,image/jpeg" (change)="onFileUpload($event, 'logoDataUrl')" />
                    </div>
                  }
                </div>
                <div>
                  <div style="font-size: 12px; font-weight: 600; margin-bottom: 6px;">ลายเซ็นผู้มีอำนาจลงนาม</div>
                  @if (comp.signatureDataUrl) {
                    <img
                      [src]="comp.signatureDataUrl"
                      alt="Signature"
                      style="max-height: 64px; border: 1px solid var(--mh-border); padding: 4px; border-radius: 6px; background: #fff;"
                    />
                  }
                  @if (auth.isAdmin()) {
                    <div style="margin-top: 6px;">
                      <input
                        type="file"
                        accept="image/png,image/jpeg"
                        (change)="onFileUpload($event, 'signatureDataUrl')"
                      />
                    </div>
                  }
                </div>
              </div>
            </div>
            @if (auth.isAdmin()) {
              <div class="form-footer">
                <button type="submit" class="button primary">บันทึกข้อมูลบริษัท</button>
              </div>
            }
          </form>
        </section>
      }

      @if (auth.isAdmin()) {
        <section class="panel">
          <div class="panel-heading">
            <h2>ผู้ใช้งานและสิทธิ์การเข้าถึง (ปิดใช้งานแทนการลบ)</h2>
            <button type="button" class="button compact primary" (click)="openNewUser()">+ เพิ่มผู้ใช้งาน</button>
          </div>
          @if (newUser(); as nu) {
            <form (ngSubmit)="createUser()" class="form-section" style="border-bottom: 1px solid var(--mh-border);">
              <div class="form-grid-3">
                <label>
                  Username *
                  <input type="text" name="username" [(ngModel)]="nu.username" required />
                </label>
                <label>
                  ชื่อแสดงผล *
                  <input type="text" name="displayName" [(ngModel)]="nu.displayName" required />
                </label>
                <label>
                  รหัสผ่าน (≥ 6 ตัว) *
                  <input type="password" name="password" [(ngModel)]="nu.password" required />
                </label>
                <label>
                  สิทธิ์
                  <select name="role" [(ngModel)]="nu.role">
                    <option value="operator">Operator (สร้าง/ออกเอกสาร)</option>
                    <option value="viewer">Viewer (อ่านอย่างเดียว)</option>
                    <option value="admin">Admin (ผู้ดูแลระบบ)</option>
                  </select>
                </label>
              </div>
              <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px;">
                <button type="button" class="button compact" (click)="newUser.set(null)">ยกเลิก</button>
                <button type="submit" class="button compact primary">สร้างผู้ใช้งาน</button>
              </div>
            </form>
          }
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>ชื่อแสดงผล</th>
                  <th>สิทธิ์</th>
                  <th>สถานะ</th>
                  <th class="table-action-column">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                @for (u of users(); track u.id) {
                  <tr>
                    <td>{{ u.username }}</td>
                    <td>{{ u.display_name }}</td>
                    <td>{{ u.role }}</td>
                    <td>
                      <span class="badge" [class]="u.active ? 'badge-success' : 'badge-neutral'">
                        {{ u.active ? 'ใช้งาน' : 'ปิดใช้งาน' }}
                      </span>
                    </td>
                    <td class="table-action-column">
                      <button
                        type="button"
                        class="button compact"
                        [class.danger]="u.active"
                        [disabled]="u.id === auth.user()?.id"
                        (click)="toggleUser(u)"
                      >
                        {{ u.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน' }}
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }

      @if (auth.canWrite()) {
        <section class="panel">
          <div class="panel-heading">
            <h2>ประวัติการทำรายการล่าสุด (Audit Log)</h2>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เวลา</th>
                  <th>ผู้ทำรายการ</th>
                  <th>ประเภท</th>
                  <th>การกระทำ</th>
                  <th>รายละเอียด</th>
                </tr>
              </thead>
              <tbody>
                @for (log of logs(); track log.id) {
                  <tr>
                    <td>{{ log.created_at | date: 'dd/MM/yyyy HH:mm' }}</td>
                    <td>{{ log.username }}</td>
                    <td>{{ log.entity_type }} #{{ log.entity_id }}</td>
                    <td><span class="badge badge-primary">{{ log.action }}</span></td>
                    <td>{{ log.change_summary }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5" class="empty-state">ยังไม่มีประวัติการทำรายการ</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>
  `,
})
export class SettingsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly confirm = inject(ConfirmationDialogService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);

  readonly company = signal<any>(null);
  readonly users = signal<any[]>([]);
  readonly logs = signal<any[]>([]);
  readonly newUser = signal<any | null>(null);

  async ngOnInit(): Promise<void> {
    const c = await this.api.getCompanySettings();
    this.company.set({
      nameTh: c.name_th,
      nameEn: c.name_en,
      address: c.address,
      taxId: c.tax_id,
      branch: c.branch,
      tel: c.tel,
      email: c.email,
      invoicePrefix: c.invoice_prefix,
      billPrefix: c.bill_prefix,
      defaultVatRate: c.default_vat_rate,
      defaultNotes: c.default_notes,
      logoDataUrl: c.logo_data_url,
      signatureDataUrl: c.signature_data_url,
    });
    if (this.auth.isAdmin()) {
      this.users.set(await this.api.listUsers());
    }
    if (this.auth.canWrite()) {
      this.logs.set(await this.api.listAuditLogs(50));
    }
  }

  onFileUpload(ev: Event, field: 'logoDataUrl' | 'signatureDataUrl'): void {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const comp = this.company();
      if (comp && typeof reader.result === 'string') {
        comp[field] = reader.result;
      }
    };
    reader.readAsDataURL(file);
  }

  async saveCompany(): Promise<void> {
    const comp = this.company();
    const confirmed = await this.confirm.run(
      {
        title: 'ยืนยันการบันทึกข้อมูลบริษัท?',
        message: 'การเปลี่ยนแปลงจะมีผลกับเอกสารใหม่ (เอกสารที่ออกแล้วจะคงข้อมูลเดิมตาม Snapshot)',
        confirmLabel: 'บันทึก',
      },
      async () => {
        await this.api.updateCompanySettings(comp);
      },
    );
    if (confirmed) {
      this.toast.success('บันทึกข้อมูลบริษัทเรียบร้อยแล้ว');
    }
  }

  openNewUser(): void {
    this.newUser.set({ username: '', displayName: '', password: '', role: 'operator' });
  }

  async createUser(): Promise<void> {
    const nu = this.newUser();
    const confirmed = await this.confirm.run(
      {
        title: 'ยืนยันการสร้างผู้ใช้งานใหม่?',
        message: `${nu.username} (${nu.role})`,
        confirmLabel: 'สร้างผู้ใช้งาน',
      },
      async () => {
        await this.api.createUser(nu);
      },
    );
    if (confirmed) {
      this.toast.success('สร้างผู้ใช้งานเรียบร้อยแล้ว');
      this.newUser.set(null);
      this.users.set(await this.api.listUsers());
    }
  }

  async toggleUser(u: any): Promise<void> {
    const nextActive = !u.active;
    const confirmed = await this.confirm.run(
      {
        title: nextActive ? 'เปิดใช้งานบัญชี?' : 'ปิดใช้งานบัญชี?',
        message: `ผู้ใช้งาน: ${u.username} (${u.display_name})`,
        confirmLabel: nextActive ? 'เปิดใช้งาน' : 'ปิดใช้งาน',
        tone: nextActive ? 'primary' : 'danger',
      },
      async () => {
        await this.api.updateUser(u.id, { active: nextActive });
      },
    );
    if (confirmed) {
      this.toast.success('อัปเดตสถานะผู้ใช้งานแล้ว');
      this.users.set(await this.api.listUsers());
    }
  }
}
