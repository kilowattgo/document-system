import { Component, ElementRef, HostListener, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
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
    FormsModule,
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
        <div class="topbar-left">
          <button
            type="button"
            class="sidebar-toggle-btn"
            [attr.aria-expanded]="isMobile() ? drawerOpen() : !collapsed()"
            aria-controls="portal-sidebar"
            aria-label="สลับแถบเมนู"
            (click)="toggleSidebar()"
          >
            <app-icon name="menu" [size]="18" />
          </button>

          <a class="brand" routerLink="/home">
            <img src="/images/company-logo.png" alt="Taweesak Hardware" class="brand-logo" />
            <span class="brand-divider" aria-hidden="true"></span>
            <span class="brand-context">
              <span class="brand-name">ร้าน ทวีศักดิ๋ ฮาร์ทแวร์</span>
              <span class="brand-sub">BILLING</span>
            </span>
          </a>
        </div>

        <div class="topbar-search">
          <div class="topbar-search-box">
            <span class="topbar-search-ico"><app-icon name="search" [size]="15" /></span>
            <input
              #quickSearchInput
              type="search"
              placeholder="ค้นหาเมนู, ใบแจ้งหนี้, ใบเสร็จ..."
              aria-label="ค้นหาด่วน"
              [ngModel]="quickSearch()"
              (focus)="searchOpen.set(true)"
              (ngModelChange)="quickSearch.set($event); searchOpen.set(true)"
              (keydown.enter)="submitQuickSearch()"
            />
            <kbd class="topbar-kbd">Ctrl K</kbd>
          </div>

          @if (searchOpen()) {
            <div class="topbar-search-menu" role="listbox" aria-label="เมนูลัด">
              @for (item of filteredQuickNav(); track item.path) {
                <button type="button" class="topbar-search-item" (click)="goQuickRoute(item.path)">
                  <app-icon [name]="item.icon" [size]="15" />
                  <span>{{ item.label }}</span>
                </button>
              } @empty {
                <div class="topbar-search-empty">กด Enter เพื่อไปหน้ารายการใบแจ้งหนี้</div>
              }
            </div>
          }
        </div>

        <div class="topbar-actions">
          <button
            class="theme-switch"
            type="button"
            role="switch"
            [class.dark]="isDark()"
            [attr.aria-checked]="isDark()"
            aria-label="สลับโหมดสี"
            [title]="isDark() ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'"
            (click)="theme.toggleLightDark()"
            (keydown.arrowleft)="setThemeMode('light', $event)"
            (keydown.arrowright)="setThemeMode('dark', $event)"
          >
            <span class="theme-knob"></span>
            <svg class="theme-sun" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" />
            </svg>
            <svg class="theme-moon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          </button>

          <a
            routerLink="/help"
            routerLinkActive="active"
            class="topbar-icon-btn"
            aria-label="คู่มือการใช้งานระบบ"
            title="คู่มือการใช้งานระบบ"
          >
            <app-icon name="info" [size]="18" />
          </a>

          <div class="user-menu-wrap">
            <button
              type="button"
              class="user-profile-trigger"
              [attr.aria-expanded]="dropdownOpen()"
              aria-haspopup="menu"
              (click)="dropdownOpen.set(!dropdownOpen())"
            >
              <span class="avatar">{{ userInitial() }}</span>
              <span class="user-meta">
                <span class="user-name">{{ auth.user()?.displayName }}</span>
                <span class="user-role">{{ roleLabel() }}</span>
              </span>
              <span class="chevron-icon" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </span>
            </button>

            @if (dropdownOpen()) {
              <div class="user-dropdown-menu" role="menu">
                <div class="dropdown-header">
                  <span class="avatar">{{ userInitial() }}</span>
                  <div class="dropdown-user-info">
                    <span class="dropdown-name">{{ auth.user()?.displayName }}</span>
                    <span class="dropdown-sub">{{ auth.user()?.username }} · {{ roleLabel() }}</span>
                  </div>
                </div>
                <button
                  type="button"
                  class="signout-btn"
                  role="menuitem"
                  (click)="dropdownOpen.set(false); auth.logout()"
                >
                  <app-icon name="log-out" [size]="15" />
                  <span>ออกจากระบบ</span>
                </button>
              </div>
            }
          </div>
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

          <div class="nav-group-label">ซื้อ-ขายและรายงาน</div>
          <a
            routerLink="/transactions"
            routerLinkActive="active"
            class="nav-item"
            title="รายการซื้อ-ขาย"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="shopping-cart" [size]="17" /></span>
            <span class="nav-lbl">รายการซื้อ-ขาย</span>
          </a>
          <a
            routerLink="/reports/monthly"
            routerLinkActive="active"
            class="nav-item"
            title="สรุปกำไรรายเดือน"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="bar-chart" [size]="17" /></span>
            <span class="nav-lbl">สรุปกำไรรายเดือน</span>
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
            routerLink="/suppliers"
            routerLinkActive="active"
            class="nav-item"
            title="ข้อมูลผู้ขาย (Suppliers)"
            (click)="closeDrawerOnMobile()"
          >
            <span class="nav-ico"><app-icon name="building" [size]="17" /></span>
            <span class="nav-lbl">ผู้ขาย (Suppliers)</span>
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
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);

  @ViewChild('quickSearchInput') quickSearchInput?: ElementRef<HTMLInputElement>;

  readonly collapsed = signal(false);
  readonly drawerOpen = signal(false);
  readonly dropdownOpen = signal(false);
  readonly isMobile = signal(typeof window !== 'undefined' ? window.innerWidth <= 768 : false);
  readonly quickSearch = signal('');
  readonly searchOpen = signal(false);
  readonly isDark = computed(() => this.theme.resolvedTheme() === 'dark');

  private readonly quickNavItems = [
    { label: 'แดชบอร์ด (Overview)', path: '/home', icon: 'home', keywords: 'dashboard overview หน้าหลัก แดชบอร์ด' },
    { label: 'รายการซื้อ-ขายและต้นทุน', path: '/transactions', icon: 'shopping-cart', keywords: 'transaction purchase cost ซื้อ ขาย ต้นทุน' },
    { label: 'บันทึกรายการซื้อ-ขายใหม่', path: '/transactions/new', icon: 'plus', keywords: 'new transaction ซื้อขาย ใหม่' },
    { label: 'สรุปกำไรและ VAT รายเดือน', path: '/reports/monthly', icon: 'bar-chart', keywords: 'monthly report profit vat รายงาน กำไร รายเดือน' },
    { label: 'ใบแจ้งหนี้ / วางบิล', path: '/invoices', icon: 'file-text', keywords: 'invoice billing ใบแจ้งหนี้ วางบิล' },
    { label: 'สร้างใบแจ้งหนี้ใหม่', path: '/invoices/new', icon: 'plus', keywords: 'new invoice สร้างใบแจ้งหนี้' },
    { label: 'ใบเสร็จ / ใบกำกับภาษี', path: '/bills', icon: 'receipt', keywords: 'bill receipt tax ใบเสร็จ ใบกำกับภาษี' },
    { label: 'ข้อมูลลูกค้า', path: '/customers', icon: 'users', keywords: 'customer ลูกค้า' },
    { label: 'ข้อมูลผู้ขาย (Suppliers)', path: '/suppliers', icon: 'building', keywords: 'supplier ผู้ขาย ร้านค้า' },
    { label: 'สินค้าและบริการ', path: '/products', icon: 'package', keywords: 'product service สินค้า บริการ' },
    { label: 'ตั้งค่าและประวัติ', path: '/settings', icon: 'settings', keywords: 'settings audit log ตั้งค่า ประวัติ' },
    { label: 'คู่มือการใช้งานระบบ', path: '/help', icon: 'info', keywords: 'help manual guide คู่มือ วิธีใช้' },
  ];

  readonly filteredQuickNav = computed(() => {
    const term = this.quickSearch().trim().toLowerCase();
    if (!term) return this.quickNavItems;
    return this.quickNavItems.filter(
      (item) => item.label.toLowerCase().includes(term) || item.keywords.toLowerCase().includes(term),
    );
  });

  ngOnInit(): void {
    void this.auth.refreshMe();
  }

  @HostListener('window:resize')
  onResize(): void {
    const mobile = window.innerWidth <= 768;
    this.isMobile.set(mobile);
    if (!mobile) this.drawerOpen.set(false);
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(ev: KeyboardEvent): void {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      this.searchOpen.set(true);
      this.quickSearchInput?.nativeElement.focus();
      return;
    }
    if (ev.key === 'Escape') {
      if (this.searchOpen()) this.searchOpen.set(false);
      if (this.dropdownOpen()) this.dropdownOpen.set(false);
      if (this.drawerOpen()) this.drawerOpen.set(false);
    }
  }

  @HostListener('document:click', ['$event'])
  onDocClick(ev: MouseEvent): void {
    const target = ev.target as Node;
    if (this.searchOpen()) {
      const searchEl = this.host.nativeElement.querySelector('.topbar-search');
      if (searchEl && !searchEl.contains(target)) {
        this.searchOpen.set(false);
      }
    }
    if (this.dropdownOpen()) {
      const menuEl = this.host.nativeElement.querySelector('.user-menu-wrap');
      if (menuEl && !menuEl.contains(target)) {
        this.dropdownOpen.set(false);
      }
    }
  }

  setThemeMode(mode: 'light' | 'dark', ev?: Event): void {
    ev?.preventDefault();
    this.theme.setPreference(mode);
  }

  goQuickRoute(path: string): void {
    this.searchOpen.set(false);
    this.quickSearch.set('');
    void this.router.navigate([path]);
  }

  submitQuickSearch(): void {
    const first = this.filteredQuickNav()[0];
    this.goQuickRoute(first ? first.path : '/invoices');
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
