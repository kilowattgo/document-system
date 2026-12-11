import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { IconComponent } from './icon.component';

export interface SelectOption {
  value: string | number;
  label: string;
  sublabel?: string;
}

@Component({
  selector: 'app-searchable-select',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="ss-wrap" [class.compact]="compact">
      @if (label) {
        <label class="ss-label" [attr.for]="id">{{ label }}</label>
      }
      <div #controlRef class="ss-control" [class.open]="open()" [class.invalid]="invalid">
        <span class="ss-search-ico"><app-icon name="search" [size]="15" /></span>
        <input
          [id]="id"
          type="text"
          role="combobox"
          [attr.aria-expanded]="open()"
          [attr.aria-invalid]="invalid"
          [placeholder]="placeholder"
          [disabled]="disabled"
          [value]="displayText()"
          (focus)="onFocus()"
          (input)="onQueryInput($event)"
          (keydown)="onKeydown($event)"
        />
        @if (hasClearableValue() && !disabled) {
          <button type="button" class="ss-clear" aria-label="ล้างตัวเลือก" (click)="clearSelection($event)">
            <app-icon name="x" [size]="14" />
          </button>
        }
      </div>
      @if (open() && !disabled && (!allowCustom || filtered().length > 0)) {
        <ul
          class="ss-listbox"
          role="listbox"
          [style.top]="boxPos().top"
          [style.bottom]="boxPos().bottom"
          [style.left]="boxPos().left"
          [style.width]="boxPos().width"
          [style.maxHeight]="boxPos().maxHeight"
        >
          @for (opt of filtered(); track opt.value; let i = $index) {
            <li
              role="option"
              [attr.aria-selected]="opt.value == value"
              [class.active]="i === highlightIdx()"
              [class.selected]="opt.value == value"
              (mousedown)="selectOption(opt, $event)"
            >
              <span class="opt-main">{{ opt.label }}</span>
              @if (opt.sublabel) {
                <span class="opt-sub">{{ opt.sublabel }}</span>
              }
            </li>
          } @empty {
            <li class="ss-empty">ไม่พบข้อมูลที่ตรงกัน</li>
          }
        </ul>
      }
    </div>
  `,
  styles: [
    `
      .ss-wrap {
        position: relative;
        display: flex;
        flex-direction: column;
      }
      .ss-label {
        font-size: 12px;
        font-weight: 600;
        color: var(--mh-ink);
        margin-bottom: 7px;
      }
      .ss-control {
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 40px;
        padding: 0 10px;
        border: 1px solid var(--mh-border-strong);
        border-radius: var(--mh-radius-control);
        background: var(--mh-surface);
      }
      .ss-wrap.compact .ss-control {
        min-height: 32px;
      }
      .ss-control.open,
      .ss-control:focus-within {
        border-color: var(--mh-primary);
        box-shadow: var(--mh-focus-ring);
      }
      .ss-control.invalid {
        border-color: var(--mh-danger);
      }
      .ss-search-ico {
        color: var(--mh-muted);
        display: inline-flex;
      }
      .ss-control input {
        border: none;
        background: transparent;
        height: 36px;
        padding: 0;
        font-size: 12px;
        flex: 1;
        min-width: 0;
        box-shadow: none !important;
      }
      .ss-wrap.compact .ss-control input {
        height: 28px;
      }
      .ss-clear {
        background: none;
        border: none;
        padding: 2px;
        color: var(--mh-muted);
        cursor: pointer;
        display: inline-flex;
      }
      .ss-listbox {
        position: fixed;
        z-index: 200;
        margin: 0;
        padding: 4px;
        list-style: none;
        overflow-y: auto;
        background: var(--mh-surface);
        border: 1px solid var(--mh-border-strong);
        border-radius: var(--mh-radius-control);
        box-shadow: var(--mh-shadow-md);
      }
      .ss-listbox li {
        padding: 7px 10px;
        border-radius: 4px;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 12px;
      }
      .ss-listbox li.active,
      .ss-listbox li:hover {
        background: var(--mh-surface-muted);
      }
      .ss-listbox li.selected {
        background: var(--mh-primary-soft);
        color: var(--mh-primary-dark);
        font-weight: 600;
      }
      .opt-sub {
        font-size: 11px;
        color: var(--mh-muted);
      }
      .ss-empty {
        color: var(--mh-muted);
        cursor: default !important;
      }
    `,
  ],
})
export class SearchableSelectComponent {
  private readonly hostRef = inject(ElementRef<HTMLElement>);
  @ViewChild('controlRef') controlRef?: ElementRef<HTMLElement>;

  @Input() id = `ss-${Math.random().toString(36).slice(2, 8)}`;
  @Input() label = '';
  @Input() placeholder = 'ค้นหาและเลือก...';
  @Input() options: SelectOption[] = [];
  @Input() value: string | number | null = null;
  @Input() text = '';
  @Input() allowCustom = false;
  @Input() minDropdownWidth = 260;
  @Input() disabled = false;
  @Input() invalid = false;
  @Input() compact = false;

  @Output() valueChange = new EventEmitter<string | number | null>();
  @Output() textChange = new EventEmitter<string>();

  readonly open = signal(false);
  readonly query = signal('');
  readonly highlightIdx = signal(0);
  readonly boxPos = signal<{ top: string; bottom: string; left: string; width: string; maxHeight: string }>({
    top: '0px',
    bottom: 'auto',
    left: '0px',
    width: '260px',
    maxHeight: '240px',
  });

  readonly filtered = computed(() => {
    const q = (this.allowCustom ? this.text : this.query()).trim().toLowerCase();
    if (!q) return this.options;
    return this.options.filter(
      (o) => o.label.toLowerCase().includes(q) || (o.sublabel && o.sublabel.toLowerCase().includes(q)),
    );
  });

  hasClearableValue(): boolean {
    if (this.allowCustom) return Boolean(this.text);
    return this.value !== null && this.value !== '';
  }

  displayText(): string {
    if (this.allowCustom) {
      return this.text ?? '';
    }
    if (this.open()) return this.query();
    const matched = this.options.find((o) => o.value == this.value);
    return matched ? matched.label : '';
  }

  private updatePosition(): void {
    const el = this.controlRef?.nativeElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 10;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const width = Math.min(
      Math.max(rect.width, this.minDropdownWidth),
      Math.max(200, window.innerWidth - margin * 2),
    );
    const left = Math.min(rect.left, Math.max(margin, window.innerWidth - width - margin));

    if (spaceBelow >= 170 || spaceBelow >= spaceAbove) {
      this.boxPos.set({
        top: `${rect.bottom + 4}px`,
        bottom: 'auto',
        left: `${left}px`,
        width: `${width}px`,
        maxHeight: `${Math.min(240, Math.max(110, spaceBelow))}px`,
      });
    } else {
      this.boxPos.set({
        top: 'auto',
        bottom: `${window.innerHeight - rect.top + 4}px`,
        left: `${left}px`,
        width: `${width}px`,
        maxHeight: `${Math.min(240, Math.max(110, spaceAbove))}px`,
      });
    }
  }

  onFocus(): void {
    if (!this.allowCustom) {
      this.query.set('');
    }
    this.highlightIdx.set(0);
    this.open.set(true);
    setTimeout(() => this.updatePosition());
  }

  onQueryInput(ev: Event): void {
    const val = (ev.target as HTMLInputElement).value;
    if (this.allowCustom) {
      this.text = val;
      this.textChange.emit(val);
      if (this.value !== null) {
        this.value = null;
        this.valueChange.emit(null);
      }
    } else {
      this.query.set(val);
    }
    this.highlightIdx.set(0);
    this.open.set(true);
    this.updatePosition();
  }

  selectOption(opt: SelectOption, ev?: Event): void {
    ev?.preventDefault();
    this.value = opt.value;
    this.valueChange.emit(opt.value);
    if (this.allowCustom) {
      this.text = opt.label;
      this.textChange.emit(opt.label);
    } else {
      this.query.set('');
    }
    this.open.set(false);
  }

  clearSelection(ev: Event): void {
    ev.stopPropagation();
    this.value = null;
    this.valueChange.emit(null);
    if (this.allowCustom) {
      this.text = '';
      this.textChange.emit('');
    } else {
      this.query.set('');
    }
  }

  onKeydown(ev: KeyboardEvent): void {
    const list = this.filtered();
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.open.set(true);
      this.updatePosition();
      this.highlightIdx.update((i) => Math.min(list.length - 1, i + 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.highlightIdx.update((i) => Math.max(0, i - 1));
    } else if (ev.key === 'Enter' && this.open() && list.length > 0) {
      ev.preventDefault();
      const target = list[this.highlightIdx()];
      if (target) this.selectOption(target);
    } else if (ev.key === 'Escape') {
      this.open.set(false);
      if (!this.allowCustom) this.query.set('');
    }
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
      if (!this.allowCustom) this.query.set('');
    }
  }
}
