import { Component, ElementRef, EventEmitter, HostListener, Input, Output, computed, inject, signal } from '@angular/core';
import { IconComponent } from './icon.component';

interface CalendarDay {
  iso: string;
  day: number;
  inMonth: boolean;
}

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

@Component({
  selector: 'app-date-range-picker',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="drp-root">
      <button
        type="button"
        class="drp-trigger"
        [class.open]="open()"
        [attr.aria-expanded]="open()"
        (click)="toggleOpen($event)"
      >
        <span class="drp-trigger-left">
          <app-icon name="calendar" [size]="14" />
          <span class="drp-trigger-text" [class.placeholder]="!from && !to">
            {{ displayText() }}
          </span>
        </span>
        @if (from || to) {
          <span
            role="button"
            tabindex="0"
            class="drp-clear"
            aria-label="ล้างช่วงวันที่"
            title="ล้างช่วงวันที่"
            (click)="clear($event)"
            (keydown.enter)="clear($event)"
          >
            <app-icon name="x" [size]="13" />
          </span>
        }
      </button>

      @if (open()) {
        <div class="drp-popover" (click)="$event.stopPropagation()">
          <div class="drp-presets">
            <button type="button" class="drp-preset-btn" (click)="applyPreset('today')">วันนี้</button>
            <button type="button" class="drp-preset-btn" (click)="applyPreset('last7')">7 วันล่าสุด</button>
            <button type="button" class="drp-preset-btn" (click)="applyPreset('thisMonth')">เดือนนี้</button>
            <button type="button" class="drp-preset-btn" (click)="applyPreset('lastMonth')">เดือนที่แล้ว</button>
            <button type="button" class="drp-preset-btn drp-preset-clear" (click)="clear($event)">ล้างค่า</button>
          </div>

          <div class="drp-nav">
            <button type="button" class="icon-button" aria-label="เดือนก่อนหน้า" (click)="shiftMonth(-1)">
              <app-icon name="chevron-left" [size]="15" />
            </button>
            <span class="drp-month-label">{{ monthLabel() }}</span>
            <button type="button" class="icon-button" aria-label="เดือนถัดไป" (click)="shiftMonth(1)">
              <app-icon name="chevron-right" [size]="15" />
            </button>
          </div>

          <div class="drp-weekdays">
            <span>อา</span>
            <span>จ</span>
            <span>อ</span>
            <span>พ</span>
            <span>พฤ</span>
            <span>ศ</span>
            <span>ส</span>
          </div>

          <div class="drp-grid">
            @for (cell of calendarCells(); track cell.iso) {
              <button
                type="button"
                class="drp-day"
                [class.muted]="!cell.inMonth"
                [class.today]="cell.iso === todayIso"
                [class.selected]="isEndpoint(cell.iso)"
                [class.in-range]="isInRange(cell.iso)"
                (mouseenter)="onHoverDay(cell.iso)"
                (mouseleave)="hoverDate.set('')"
                (click)="pickDay(cell.iso)"
              >
                {{ cell.day }}
              </button>
            }
          </div>

          <div class="drp-hint">
            @if (draftFrom() && !draftTo()) {
              <span>คลิกวันที่สิ้นสุด (เริ่ม {{ formatIso(draftFrom()) }})</span>
            } @else {
              <span>คลิกเลือกวันเริ่มต้น และวันสิ้นสุด</span>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .drp-root {
        position: relative;
        width: 100%;
      }
      .drp-trigger {
        width: 100%;
        height: 32px;
        padding: 0 8px 0 10px;
        border: 1px solid var(--mh-border);
        border-radius: var(--mh-radius-control, 6px);
        background: var(--mh-surface);
        color: var(--mh-ink);
        font: inherit;
        font-size: 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        cursor: pointer;
        text-align: left;
      }
      .drp-trigger:hover,
      .drp-trigger.open {
        border-color: var(--mh-primary);
      }
      .drp-trigger-left {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        color: var(--mh-muted);
      }
      .drp-trigger-text {
        color: var(--mh-ink);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .drp-trigger-text.placeholder {
        color: var(--mh-muted);
      }
      .drp-clear {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18px;
        height: 18px;
        border-radius: 4px;
        color: var(--mh-muted);
        flex-shrink: 0;
      }
      .drp-clear:hover {
        background: var(--mh-primary-soft);
        color: var(--mh-ink);
      }
      .drp-popover {
        position: absolute;
        top: calc(100% + 4px);
        right: 0;
        z-index: 60;
        min-width: 288px;
        background: var(--mh-surface);
        border: 1px solid var(--mh-border);
        border-radius: 10px;
        box-shadow: var(--mh-shadow-lg);
        padding: 10px;
      }
      @media (max-width: 640px) {
        .drp-popover {
          left: 0;
          right: auto;
        }
      }
      .drp-presets {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        padding-bottom: 8px;
        margin-bottom: 8px;
        border-bottom: 1px solid var(--mh-border);
      }
      .drp-preset-btn {
        border: 1px solid var(--mh-border);
        background: var(--mh-surface);
        color: var(--mh-ink-soft);
        font: inherit;
        font-size: 11px;
        padding: 3px 7px;
        border-radius: 5px;
        cursor: pointer;
      }
      .drp-preset-btn:hover {
        border-color: var(--mh-primary);
        color: var(--mh-primary);
        background: var(--mh-primary-soft);
      }
      .drp-preset-clear {
        margin-left: auto;
      }
      .drp-nav {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 6px;
      }
      .drp-month-label {
        font-size: 13px;
        font-weight: 700;
        color: var(--mh-ink);
      }
      .drp-weekdays {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        text-align: center;
        font-size: 11px;
        font-weight: 600;
        color: var(--mh-muted);
        margin-bottom: 4px;
      }
      .drp-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
      }
      .drp-day {
        height: 30px;
        border: 1px solid transparent;
        border-radius: 6px;
        background: transparent;
        color: var(--mh-ink);
        font: inherit;
        font-size: 12px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .drp-day.muted {
        color: var(--mh-muted);
        opacity: 0.55;
      }
      .drp-day.today:not(.selected) {
        border-color: var(--mh-primary);
      }
      .drp-day:hover:not(.selected) {
        background: var(--mh-primary-soft);
      }
      .drp-day.in-range {
        background: var(--mh-primary-soft);
        color: var(--mh-primary-dark, var(--mh-primary));
      }
      .drp-day.selected {
        background: var(--mh-primary);
        color: #fff;
        font-weight: 700;
      }
      .drp-hint {
        margin-top: 8px;
        padding-top: 6px;
        border-top: 1px solid var(--mh-border);
        font-size: 11px;
        color: var(--mh-muted);
        text-align: center;
      }
    `,
  ],
})
export class DateRangePickerComponent {
  private readonly host = inject(ElementRef<HTMLElement>);

  @Input() from = '';
  @Input() to = '';
  @Input() placeholder = 'เลือกช่วงวันที่';
  @Output() rangeChange = new EventEmitter<{ from: string; to: string }>();

  readonly todayIso = toIsoDate(new Date());
  readonly open = signal(false);
  readonly viewYear = signal(new Date().getFullYear());
  readonly viewMonth = signal(new Date().getMonth());
  readonly draftFrom = signal('');
  readonly draftTo = signal('');
  readonly hoverDate = signal('');

  readonly monthLabel = computed(() => `${THAI_MONTHS[this.viewMonth()]} ${this.viewYear()}`);

  readonly calendarCells = computed<CalendarDay[]>(() => {
    const year = this.viewYear();
    const month = this.viewMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = firstOfMonth.getDay();
    const startDate = new Date(year, month, 1 - startOffset);

    const cells: CalendarDay[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
      cells.push({
        iso: toIsoDate(d),
        day: d.getDate(),
        inMonth: d.getMonth() === month,
      });
    }
    return cells;
  });

  displayText(): string {
    if (this.from && this.to) {
      return `${formatDisplayDate(this.from)} - ${formatDisplayDate(this.to)}`;
    }
    if (this.from) return `ตั้งแต่ ${formatDisplayDate(this.from)}`;
    if (this.to) return `ถึง ${formatDisplayDate(this.to)}`;
    return this.placeholder;
  }

  formatIso(iso: string): string {
    return formatDisplayDate(iso);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(ev: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(ev.target as Node)) {
      this.open.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEsc(): void {
    if (this.open()) {
      this.open.set(false);
    }
  }

  toggleOpen(ev: Event): void {
    ev.stopPropagation();
    const next = !this.open();
    if (next) {
      this.draftFrom.set(this.from);
      this.draftTo.set(this.to);
      this.hoverDate.set('');
      const anchor = this.from || this.to;
      const m = anchor.match(/^(\d{4})-(\d{2})-/);
      if (m) {
        this.viewYear.set(Number(m[1]));
        this.viewMonth.set(Number(m[2]) - 1);
      } else {
        const now = new Date();
        this.viewYear.set(now.getFullYear());
        this.viewMonth.set(now.getMonth());
      }
    }
    this.open.set(next);
  }

  shiftMonth(delta: number): void {
    const d = new Date(this.viewYear(), this.viewMonth() + delta, 1);
    this.viewYear.set(d.getFullYear());
    this.viewMonth.set(d.getMonth());
  }

  onHoverDay(iso: string): void {
    if (this.draftFrom() && !this.draftTo()) {
      this.hoverDate.set(iso);
    }
  }

  pickDay(iso: string): void {
    const start = this.draftFrom();
    const end = this.draftTo();
    if (!start || (start && end)) {
      this.draftFrom.set(iso);
      this.draftTo.set('');
      this.hoverDate.set('');
      return;
    }

    const [from, to] = iso < start ? [iso, start] : [start, iso];
    this.draftFrom.set(from);
    this.draftTo.set(to);
    this.hoverDate.set('');
    this.open.set(false);
    this.rangeChange.emit({ from, to });
  }

  isEndpoint(iso: string): boolean {
    const start = this.draftFrom();
    const end = this.draftTo();
    return iso === start || (!!end && iso === end);
  }

  isInRange(iso: string): boolean {
    const start = this.draftFrom();
    if (!start) return false;
    const end = this.draftTo() || this.hoverDate();
    if (!end) return false;
    const [lo, hi] = end < start ? [end, start] : [start, end];
    return iso > lo && iso < hi;
  }

  applyPreset(kind: 'today' | 'last7' | 'thisMonth' | 'lastMonth'): void {
    const now = new Date();
    let from = '';
    let to = '';

    if (kind === 'today') {
      from = toIsoDate(now);
      to = from;
    } else if (kind === 'last7') {
      to = toIsoDate(now);
      from = toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
    } else if (kind === 'thisMonth') {
      from = toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
      to = toIsoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    } else if (kind === 'lastMonth') {
      from = toIsoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      to = toIsoDate(new Date(now.getFullYear(), now.getMonth(), 0));
    }

    this.draftFrom.set(from);
    this.draftTo.set(to);
    this.open.set(false);
    this.rangeChange.emit({ from, to });
  }

  clear(ev: Event): void {
    ev.stopPropagation();
    this.draftFrom.set('');
    this.draftTo.set('');
    this.hoverDate.set('');
    this.open.set(false);
    this.rangeChange.emit({ from: '', to: '' });
  }
}
