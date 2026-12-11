import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';

@Component({
  selector: 'app-sort-header',
  standalone: true,
  imports: [IconComponent],
  template: `
    <button type="button" class="sort-btn" [class.numeric]="numeric" (click)="sort.emit()">
      @if (numeric) {
        <span class="sort-ico">
          <app-icon [name]="direction === 'asc' ? 'chevron-up' : 'chevron-down'" [size]="14" />
        </span>
      }
      <span>{{ label }}</span>
      @if (!numeric) {
        <span class="sort-ico" [class.active]="direction !== ''">
          <app-icon [name]="direction === 'asc' ? 'chevron-up' : 'chevron-down'" [size]="14" />
        </span>
      }
    </button>
  `,
  styles: [
    `
      .sort-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-height: 32px;
        padding: 0;
        border: none;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .sort-ico {
        opacity: 0.35;
        display: inline-flex;
      }
      .sort-ico.active {
        opacity: 1;
        color: var(--mh-primary);
      }
    `,
  ],
})
export class SortHeaderComponent {
  @Input() label = '';
  @Input() direction: '' | 'asc' | 'desc' = '';
  @Input() numeric = false;
  @Output() sort = new EventEmitter<void>();
}

@Component({
  selector: 'app-table-paginator',
  standalone: true,
  template: `
    <div class="pg-bar">
      <div class="pg-range">{{ rangeText() }}</div>
      <div class="pg-controls">
        <label class="pg-size">
          <span>แถวต่อหน้า</span>
          <select [value]="pageSize" (change)="onSizeChange($event)">
            <option [value]="10">10</option>
            <option [value]="25">25</option>
            <option [value]="50">50</option>
            <option [value]="100">100</option>
          </select>
        </label>
        <div class="pg-nav">
          <button type="button" class="button compact" [disabled]="page <= 1" (click)="pageChange.emit(1)">
            หน้าแรก
          </button>
          <button type="button" class="button compact" [disabled]="page <= 1" (click)="pageChange.emit(page - 1)">
            ก่อนหน้า
          </button>
          <span class="pg-current" aria-current="page">หน้า {{ page }} / {{ totalPages() }}</span>
          <button
            type="button"
            class="button compact"
            [disabled]="page >= totalPages()"
            (click)="pageChange.emit(page + 1)"
          >
            ถัดไป
          </button>
          <button
            type="button"
            class="button compact"
            [disabled]="page >= totalPages()"
            (click)="pageChange.emit(totalPages())"
          >
            สุดท้าย
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .pg-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 20px;
        border-top: 1px solid var(--mh-border);
        background: var(--mh-surface-muted);
        font-size: 12px;
        color: var(--mh-muted);
      }
      .pg-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
      }
      .pg-size {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .pg-size select {
        width: auto;
        height: 30px;
        padding: 0 8px;
      }
      .pg-nav {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .pg-current {
        padding: 0 6px;
        font-weight: 600;
        color: var(--mh-ink);
      }
    `,
  ],
})
export class TablePaginatorComponent {
  @Input() total = 0;
  @Input() page = 1;
  @Input() pageSize = 10;
  @Output() pageChange = new EventEmitter<number>();
  @Output() pageSizeChange = new EventEmitter<number>();

  totalPages(): number {
    return Math.max(1, Math.ceil(this.total / (this.pageSize || 10)));
  }

  rangeText(): string {
    if (this.total === 0) return '0–0 จาก 0 รายการ';
    const start = (this.page - 1) * this.pageSize + 1;
    const end = Math.min(this.total, this.page * this.pageSize);
    return `${start}–${end} จาก ${this.total} รายการ`;
  }

  onSizeChange(ev: Event): void {
    const val = Number((ev.target as HTMLSelectElement).value) || 10;
    this.pageSizeChange.emit(val);
  }
}

export interface RowAction {
  label: string;
  path?: string[];
  queryParams?: Record<string, string>;
  run?: () => void;
  destructive?: boolean;
}

@Component({
  selector: 'app-row-action-menu',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
    @if (actions.length === 0) {
      <span>—</span>
    } @else {
      <div class="ram-wrap">
        <button
          #triggerBtn
          type="button"
          class="button compact"
          [attr.aria-expanded]="open()"
          [attr.aria-label]="'จัดการ ' + recordLabel"
          (click)="toggle($event)"
        >
          <span>จัดการ</span>
          <app-icon name="chevron-down" [size]="14" />
        </button>
        @if (open()) {
          <div
            class="ram-menu"
            role="menu"
            [style.top]="menuPos().top"
            [style.bottom]="menuPos().bottom"
            [style.right]="menuPos().right"
          >
            @for (act of regularActions(); track act.label) {
              @if (act.path) {
                <a
                  class="ram-item"
                  role="menuitem"
                  [routerLink]="act.path"
                  [queryParams]="act.queryParams || {}"
                  (click)="open.set(false)"
                >
                  {{ act.label }}
                </a>
              } @else {
                <button type="button" class="ram-item" role="menuitem" (click)="runAction(act)">
                  {{ act.label }}
                </button>
              }
            }
            @if (destructiveActions().length > 0 && regularActions().length > 0) {
              <hr class="ram-sep" />
            }
            @for (act of destructiveActions(); track act.label) {
              <button type="button" class="ram-item danger" role="menuitem" (click)="runAction(act)">
                {{ act.label }}
              </button>
            }
          </div>
        }
      </div>
    }
  `,
  styles: [
    `
      .ram-wrap {
        position: relative;
        display: inline-block;
      }
      .ram-menu {
        position: fixed;
        z-index: 200;
        min-width: 200px;
        padding: 4px;
        background: var(--mh-surface);
        border: 1px solid var(--mh-border-strong);
        border-radius: var(--mh-radius-control);
        box-shadow: var(--mh-shadow-md);
        display: flex;
        flex-direction: column;
      }
      .ram-item {
        display: block;
        width: 100%;
        text-align: left;
        padding: 8px 10px;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: var(--mh-ink-soft);
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        text-decoration: none;
      }
      .ram-item:hover {
        background: var(--mh-surface-muted);
      }
      .ram-item.danger {
        color: var(--mh-danger);
      }
      .ram-item.danger:hover {
        background: var(--mh-danger-soft);
      }
      .ram-sep {
        border: none;
        border-top: 1px solid var(--mh-border);
        margin: 4px 0;
      }
    `,
  ],
})
export class RowActionMenuComponent {
  private readonly hostRef = inject(ElementRef<HTMLElement>);
  @ViewChild('triggerBtn') triggerBtn?: ElementRef<HTMLButtonElement>;
  @Input() recordLabel = '';
  @Input() actions: RowAction[] = [];
  readonly open = signal(false);
  readonly menuPos = signal<{ top: string; bottom: string; right: string }>({
    top: '0px',
    bottom: 'auto',
    right: '16px',
  });

  regularActions() {
    return this.actions.filter((a) => !a.destructive);
  }

  destructiveActions() {
    return this.actions.filter((a) => a.destructive);
  }

  private updatePosition(): void {
    const btn = this.triggerBtn?.nativeElement;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const right = Math.max(12, window.innerWidth - rect.right);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const estimatedHeight = Math.min(260, this.actions.length * 36 + 16);

    if (spaceBelow >= estimatedHeight || spaceBelow >= rect.top - 12) {
      this.menuPos.set({
        top: `${rect.bottom + 4}px`,
        bottom: 'auto',
        right: `${right}px`,
      });
    } else {
      this.menuPos.set({
        top: 'auto',
        bottom: `${window.innerHeight - rect.top + 4}px`,
        right: `${right}px`,
      });
    }
  }

  toggle(ev: Event): void {
    ev.stopPropagation();
    const next = !this.open();
    this.open.set(next);
    if (next) {
      this.updatePosition();
    }
  }

  runAction(act: RowAction): void {
    this.open.set(false);
    act.run?.();
  }

  @HostListener('window:resize')
  @HostListener('window:scroll')
  onViewportChange(): void {
    if (this.open()) {
      this.updatePosition();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocClick(ev: Event): void {
    if (!this.hostRef.nativeElement.contains(ev.target as Node)) {
      this.open.set(false);
    }
  }
}
