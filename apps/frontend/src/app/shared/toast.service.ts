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
          <button type="button" class="toast-close" aria-label="ปิดการแจ้งเตือน" (click)="toast.dismiss(t.id)">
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
        top: 72px;
        right: 20px;
        z-index: 250;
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
        padding: 11px 14px;
        border-radius: 10px;
        border: 1px solid #a5b4fc;
        background: #e0e7ff;
        color: #312e81;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.16);
        font-size: 12.5px;
        font-weight: 600;
      }
      .toast-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        cursor: pointer;
        opacity: 0.75;
        flex-shrink: 0;
      }
      .toast-close:hover {
        opacity: 1;
        background: rgba(0, 0, 0, 0.08);
      }
      .tone-success {
        border-color: #6ee7b7;
        background: #d1fae5;
        color: #065f46;
      }
      .tone-error {
        border-color: #fca5a5;
        background: #fee2e2;
        color: #991b1b;
      }
      .tone-info {
        border-color: #a5b4fc;
        background: #e0e7ff;
        color: #312e81;
      }
    `,
  ],
})
export class ToastOutletComponent {
  readonly toast = inject(ToastService);
}
