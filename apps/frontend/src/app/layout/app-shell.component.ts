import { Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { ThemeService } from '../core/theme.service';
import { ConfirmationDialogComponent } from '../shared/confirmation-dialog.service';
import { IconComponent } from '../shared/icon.component';
import { PdfPreviewModalComponent } from '../shared/pdf-preview-modal.service';
import { ToastOutletComponent } from '../shared/toast.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    IconComponent,
    ConfirmationDialogComponent,
    PdfPreviewModalComponent,
    ToastOutletComponent,
  ],
  template: `
    <div class="shell" [class.sidebar-collapsed]="collapsed()">
      <a class="skip-link no-print" href="#main">ข้ามไปยังเนื้อหาหลัก</a>

      <header class="topbar no-print">
        <button
          type="button"
          class="icon-button menu-toggle"
          [attr.aria-expanded]="isMobile() ? drawerOpen() : !collapsed()"
          aria-controls="portal-sidebar"
          aria-label="สลับแถบเมนู"
          (click)="toggleSidebar()"
        >
          <app-icon name="menu" [size]="20" />
        </button>

        <a class="brand" routerLink="/home">
          <img src="/images/company-logo.png" alt="Taweesak Hardware" class="brand-logo" />
          <span class="brand-divider" aria-hidden="true"></span>
          <span class="brand-context">
            <span class="brand-name">ร้าน ทวีศักดิ๋ ฮาร์ทแวร์</span>
            <span class="brand-sub">ระบบออกใบแจ้งหนี้และใบเสร็จรับเงิน</span>
          </span>
        </a>

        <div class="topbar-actions">
          <button
            type="button"
            class="icon-button"
            [attr.aria-label]="theme.resolvedTheme() === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'"
            [title]="theme.resolvedTheme() === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'"
            (click)="theme.toggleLightDark()"
          >
            <app-icon [name]="theme.resolvedTheme() === 'dark' ? 'sun' : 'moon'" [size]="18" />
          </button>

          <div class="user-pill">
            <span class="avatar">{{ userInitial() }}</span>
            <span class="user-meta">
              <span class="user-name">{{ auth.user()?.displayName }}</span>
              <span class="user-role">{{ roleLabel() }}</span>
            </span>
          </div>

          <button type="button" class="icon-button" aria-label="ออกจากระบบ" title="ออกจากระบบ" (click)="auth.logout()">
            <app-icon name="log-out" [size]="18" />
          </button>
        </div>
      </header>

      @if (drawerOpen()) {
        <button
          type="button"
          class="drawer-backdrop no-print"
          aria-label="ปิดเมนู"
          (click)="drawerOpen.set(false)"
        ></button>
      }

      <aside id="portal-sidebar" class="sidebar no-print" [class.open]="drawerOpen()">
        <nav aria-label="เมนูหลัก" class="sidebar-nav">
          <div class="nav-group-label">ภาพรวม</div>
          <a
            routerLink="/home"
            routerLinkActive="active"
            class="nav-item"
            title="แดชบอร์ด"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="home" [size]="17" /></span>
            <span class="nav-lbl">แดชบอร์ด</span>
          </a>

          <div class="nav-group-label">เอกสารการขาย</div>
          <a
            routerLink="/invoices"
            routerLinkActive="active"
            class="nav-item"
            title="ใบแจ้งหนี้ / วางบิล"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="file-text" [size]="17" /></span>
            <span class="nav-lbl">ใบแจ้งหนี้ / วางบิล</span>
          </a>
          <a
            routerLink="/bills"
            routerLinkActive="active"
            class="nav-item"
            title="ใบเสร็จรับเงิน / ใบกำกับภาษี"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="receipt" [size]="17" /></span>
            <span class="nav-lbl">ใบเสร็จ / ใบกำกับภาษี</span>
          </a>

          <div class="nav-group-label">ข้อมูลหลัก</div>
          <a
            routerLink="/customers"
            routerLinkActive="active"
            class="nav-item"
            title="ข้อมูลลูกค้า"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="users" [size]="17" /></span>
            <span class="nav-lbl">ลูกค้า</span>
          </a>
          <a
            routerLink="/products"
            routerLinkActive="active"
            class="nav-item"
            title="สินค้าและบริการ"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="package" [size]="17" /></span>
            <span class="nav-lbl">สินค้าและบริการ</span>
          </a>

          <div class="nav-group-label">ระบบ</div>
          <a
            routerLink="/settings"
            routerLinkActive="active"
            class="nav-item"
            title="ตั้งค่าและประวัติ"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="settings" [size]="17" /></span>
            <span class="nav-lbl">ตั้งค่าและประวัติ</span>
          </a>
        </nav>

        <div class="sidebar-bottom">
          <div class="access-note">สิทธิ์ปัจจุบัน: {{ roleLabel() }}</div>
        </div>
      </aside>

      <main id="main" tabindex="-1" class="main-content">
        <router-outlet />
      </main>

      <app-confirm-dialog class="no-print" />
      <app-pdf-preview-modal class="no-print" />
      <app-toast-outlet class="no-print" />
    </div>
  `,
  styleUrl: './app-shell.component.scss',
})
export class AppShellComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);

  readonly collapsed = signal(false);
  readonly drawerOpen = signal(false);
  readonly isMobile = signal(typeof window !== 'undefined' ? window.innerWidth <= 1100 : false);

  ngOnInit(): void {
    void this.auth.refreshMe();
  }

  @HostListener('window:resize')
  onResize(): void {
    const mobile = window.innerWidth <= 1100;
    this.isMobile.set(mobile);
    if (!mobile) this.drawerOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEsc(): void {
    if (this.drawerOpen()) this.drawerOpen.set(false);
  }

  toggleSidebar(): void {
    if (this.isMobile()) {
      this.drawerOpen.update((v) => !v);
    } else {
      this.collapsed.update((v) => !v);
    }
  }

  closeDrawerOnMobile(): void {
    if (this.isMobile()) {
      this.drawerOpen.set(false);
    }
  }

  userInitial(): string {
    const name = this.auth.user()?.displayName || this.auth.user()?.username || 'U';
    return name.slice(0, 1).toUpperCase();
  }

  roleLabel(): string {
    const r = this.auth.user()?.role;
    if (r === 'admin') return 'ผู้ดูแลระบบ';
    if (r === 'operator') return 'เจ้าหน้าที่ออกเอกสาร';
    return 'ผู้ตรวจสอบ (อ่านอย่างเดียว)';
  }
}
