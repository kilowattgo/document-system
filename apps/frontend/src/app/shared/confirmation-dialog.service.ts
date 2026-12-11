import { Component, Injectable, inject, signal } from '@angular/core';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  tone?: 'primary' | 'danger';
}

interface ActiveDialog {
  options: ConfirmOptions;
  action: () => Promise<void>;
  resolve: (confirmed: boolean) => void;
}

@Injectable({ providedIn: 'root' })
export class ConfirmationDialogService {
  readonly active = signal<ActiveDialog | null>(null);
  readonly busy = signal(false);
  readonly errorMessage = signal('');
  private lastFocused: HTMLElement | null = null;

  run(options: ConfirmOptions, action: () => Promise<void>): Promise<boolean> {
    this.lastFocused = document.activeElement as HTMLElement | null;
    this.errorMessage.set('');
    this.busy.set(false);
    return new Promise<boolean>((resolve) => {
      this.active.set({ options, action, resolve });
    });
  }

  cancel(): void {
    if (this.busy()) return;
    const dlg = this.active();
    this.active.set(null);
    this.lastFocused?.focus();
    dlg?.resolve(false);
  }

  async confirm(): Promise<void> {
    const dlg = this.active();
    if (!dlg || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      await dlg.action();
      this.active.set(null);
      this.busy.set(false);
      this.lastFocused?.focus();
      dlg.resolve(true);
    } catch (err: any) {
      this.busy.set(false);
      this.errorMessage.set(err?.error?.message || err?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
    }
  }
}

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  template: `
    @if (svc.active(); as dlg) {
      <div class="dlg-backdrop" (click)="svc.cancel()">
        <div
          class="dlg-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dlg-title"
          (click)="$event.stopPropagation()"
        >
          <h2 id="confirm-dlg-title">{{ dlg.options.title }}</h2>
          <p class="dlg-msg">{{ dlg.options.message }}</p>
          @if (svc.errorMessage()) {
            <div class="alert-banner" role="alert">{{ svc.errorMessage() }}</div>
          }
          <div class="dlg-actions">
            <button type="button" class="button" [disabled]="svc.busy()" (click)="svc.cancel()">
              {{ dlg.options.cancelLabel || 'ยกเลิก' }}
            </button>
            <button
              type="button"
              class="button"
              [class.primary]="dlg.options.tone !== 'danger'"
              [class.danger-solid]="dlg.options.tone === 'danger'"
              [disabled]="svc.busy()"
              (click)="svc.confirm()"
            >
              {{ svc.busy() ? (dlg.options.busyLabel || 'กำลังดำเนินการ...') : (dlg.options.confirmLabel || 'ยืนยัน') }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .dlg-backdrop {
        position: fixed;
        inset: 0;
        z-index: 100;
        background: var(--mh-overlay);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .dlg-card {
        width: min(520px, 100%);
        background: var(--mh-surface);
        border: 1px solid var(--mh-border);
        border-radius: var(--mh-radius-dialog);
        box-shadow: var(--mh-shadow-lg);
        padding: 20px;
      }
      .dlg-card h2 {
        margin: 0 0 8px;
        font-size: 16px;
        font-weight: 700;
        color: var(--mh-ink);
      }
      .dlg-msg {
        margin: 0 0 16px;
        font-size: 13px;
        color: var(--mh-ink-soft);
        white-space: pre-line;
      }
      .dlg-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 16px;
      }
    `,
  ],
})
export class ConfirmationDialogComponent {
  readonly svc = inject(ConfirmationDialogService);
}
