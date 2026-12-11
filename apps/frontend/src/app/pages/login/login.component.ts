import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    <div class="login-page">
      <button
        type="button"
        class="icon-button theme-btn"
        [attr.aria-label]="theme.resolvedTheme() === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'"
        (click)="theme.toggleLightDark()"
      >
        <app-icon [name]="theme.resolvedTheme() === 'dark' ? 'sun' : 'moon'" [size]="18" />
      </button>

      <main class="login-wrap">
        <form class="login-card" (ngSubmit)="submit()">
          <div class="login-brand">
            <img src="/images/company-logo.png" alt="Taweesak Hardware" class="login-logo" />
            <div>
              <div class="brand-th">ร้าน ทวีศักดิ๋ ฮาร์ทแวร์</div>
              <div class="brand-en">TAWEESAK HARDWARE</div>
            </div>
          </div>

          <div class="login-rule"></div>
          <div class="login-eyebrow">ระบบออกเอกสารการขาย</div>
          <h1>เข้าสู่ระบบ</h1>
          <p class="login-sub">จัดการใบแจ้งหนี้ / วางบิล และใบเสร็จรับเงิน / ใบกำกับภาษี</p>

          <div class="field-group">
            <label for="login-username">ชื่อผู้ใช้งาน</label>
            <input
              id="login-username"
              name="username"
              type="text"
              autocomplete="username"
              placeholder="กรอกชื่อผู้ใช้งาน"
              [(ngModel)]="username"
              required
            />
          </div>

          <div class="field-group">
            <label for="login-password">รหัสผ่าน</label>
            <div class="pw-frame">
              <input
                id="login-password"
                name="password"
                [type]="showPassword() ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="กรอกรหัสผ่าน"
                [(ngModel)]="password"
                required
              />
              <button
                type="button"
                class="pw-toggle"
                [attr.aria-pressed]="showPassword()"
                [attr.aria-label]="showPassword() ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'"
                (click)="showPassword.set(!showPassword())"
              >
                {{ showPassword() ? 'ซ่อน' : 'แสดง' }}
              </button>
            </div>
          </div>

          @if (errorMessage()) {
            <div class="alert-banner login-error" role="alert">{{ errorMessage() }}</div>
          }

          <button type="submit" class="button primary login-submit" [disabled]="loading()">
            {{ loading() ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ' }}
          </button>

          <div class="login-hint">
            บัญชีเริ่มต้น: <code>admin / admin1234</code> · <code>operator / operator1234</code>
          </div>
        </form>
      </main>
    </div>
  `,
  styles: [
    `
      .login-page {
        min-height: 100dvh;
        background: var(--mh-bg);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px 16px;
        position: relative;
      }
      .theme-btn {
        position: fixed;
        top: 16px;
        right: 18px;
      }
      .login-wrap {
        width: min(440px, 100%);
      }
      .login-card {
        background: var(--mh-surface);
        border: 1px solid var(--mh-border);
        border-radius: var(--mh-radius-card);
        padding: 24px;
        box-shadow: var(--mh-shadow-xs);
      }
      .login-brand {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 18px;
      }
      .login-logo {
        height: 44px;
        width: auto;
        object-fit: contain;
      }
      .brand-th {
        font-size: 14px;
        font-weight: 700;
        color: var(--mh-ink);
      }
      .brand-en {
        font-size: 11px;
        font-weight: 600;
        color: var(--mh-muted);
      }
      .login-rule {
        width: 42px;
        height: 3px;
        border-radius: 2px;
        background: var(--mh-login-rule);
        margin-bottom: 10px;
      }
      .login-eyebrow {
        font-size: 11px;
        font-weight: 700;
        color: var(--mh-primary);
        margin-bottom: 4px;
      }
      h1 {
        margin: 0;
        font-size: 26px;
        font-weight: 700;
        color: var(--mh-ink);
      }
      .login-sub {
        margin: 4px 0 18px;
        font-size: 12px;
        color: var(--mh-muted);
      }
      .field-group {
        margin-bottom: 14px;
        display: flex;
        flex-direction: column;
      }
      .field-group label {
        font-size: 11px;
        font-weight: 600;
        color: var(--mh-ink);
        margin-bottom: 6px;
      }
      .field-group input {
        height: 44px;
      }
      .pw-frame {
        display: flex;
        align-items: center;
        height: 44px;
        border: 1px solid var(--mh-border-strong);
        border-radius: var(--mh-radius-control);
        background: var(--mh-surface);
        padding-right: 6px;
      }
      .pw-frame:focus-within {
        border-color: var(--mh-primary);
        box-shadow: var(--mh-focus-ring);
      }
      .pw-frame input {
        border: none;
        background: transparent;
        height: 42px;
        box-shadow: none !important;
        flex: 1;
      }
      .pw-toggle {
        border: none;
        background: transparent;
        color: var(--mh-primary);
        font-size: 11px;
        font-weight: 600;
        padding: 6px 10px;
        cursor: pointer;
      }
      .login-error {
        margin-bottom: 12px;
      }
      .login-submit {
        width: 100%;
        height: 44px;
        margin-top: 6px;
        font-size: 13px;
        font-weight: 700;
      }
      .login-hint {
        margin-top: 16px;
        padding-top: 12px;
        border-top: 1px solid var(--mh-border);
        font-size: 11px;
        color: var(--mh-muted);
        text-align: center;
      }
      code {
        background: var(--mh-bg-soft);
        padding: 2px 5px;
        border-radius: 4px;
      }
    `,
  ],
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly theme = inject(ThemeService);

  username = '';
  password = '';
  readonly showPassword = signal(false);
  readonly loading = signal(false);
  readonly errorMessage = signal('');

  async submit(): Promise<void> {
    if (!this.username.trim() || !this.password) {
      this.errorMessage.set('กรุณาระบุชื่อผู้ใช้งานและรหัสผ่าน');
      return;
    }
    this.loading.set(true);
    this.errorMessage.set('');
    try {
      await this.auth.login(this.username.trim(), this.password);
      void this.router.navigate(['/home']);
    } catch (err: any) {
      this.errorMessage.set(err?.error?.message || 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบชื่อผู้ใช้และรหัสผ่าน');
    } finally {
      this.loading.set(false);
    }
  }
}
