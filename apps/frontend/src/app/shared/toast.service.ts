import { Component, Injectable, inject, signal } from '@angular/core';
import { IconComponent } from './icon.component';

export interface ToastItem {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly items = signal<ToastItem[]>([]);
  private seq = 1;

  show(message: string, tone: 'success' | 'error' | 'info' = 'info'): void {
    const id = this.seq++;
    this.items.update((list) => [...list, { id, tone, message }]);
    setTimeout(() => this.dismiss(id), 4000);
  }

  success(message: string): void {
    this.show(message, 'success');
  }

  error(message: string): void {
    this.show(message, 'error');
  }

  dismiss(id: number): void {
    this.items.update((list) => list.filter((t) => t.id !== id));
  }
}

@Component({
  selector: 'app-toast-outlet',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="toast-stack" aria-live="polite">
      @for (t of toast.items(); track t.id) {
        <div class="toast-card" [class]="'toast-card tone-' + t.tone" role="status">
          <span class="toast-msg">{{ t.message }}</span>
          <button type="button" class="icon-button" aria-label="ปิดการแจ้งเตือน" (click)="toast.dismiss(t.id)">
            <app-icon name="x" [size]="15" />
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .toast-stack {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 90;
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-width: 380px;
      }
      .toast-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 8px;
        background: var(--mh-surface);
        border: 1px solid var(--mh-border-strong);
        box-shadow: var(--mh-shadow-md);
        font-size: 12px;
        font-weight: 500;
      }
      .tone-success {
        border-color: var(--mh-success-border);
        background: var(--mh-success-soft);
        color: var(--mh-success);
      }
      .tone-error {
        border-color: var(--mh-danger-border);
        background: var(--mh-danger-soft);
        color: var(--mh-danger);
      }
      .tone-info {
        border-color: var(--mh-border-strong);
        color: var(--mh-ink);
      }
    `,
  ],
})
export class ToastOutletComponent {
  readonly toast = inject(ToastService);
}
