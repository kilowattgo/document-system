import { Component, HostListener, Injectable, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { IconComponent } from './icon.component';

export interface PdfPreviewOptions {
  title: string;
  filename: string;
  loadPdf: (copy: 'all' | 'original') => Promise<Blob>;
  initialCopy?: 'all' | 'original';
  showCopyToggle?: boolean;
  allCopyLabel?: string;
}

@Injectable({ providedIn: 'root' })
export class PdfPreviewService {
  private readonly sanitizer = inject(DomSanitizer);

  private readonly openState = signal<PdfPreviewOptions | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly copyMode = signal<'all' | 'original'>('all');
  readonly safeUrl = signal<SafeResourceUrl | null>(null);

  private blobUrl: string | null = null;
  private currentBlob: Blob | null = null;
  private requestToken = 0;

  readonly isOpen = computed(() => this.openState() !== null);
  readonly title = computed(() => this.openState()?.title ?? '');
  readonly filename = computed(() => this.openState()?.filename ?? '');
  readonly showCopyToggle = computed(() => this.openState()?.showCopyToggle ?? false);
  readonly allCopyLabel = computed(() => this.openState()?.allCopyLabel ?? 'ครบทุกชุด');

  async open(opts: PdfPreviewOptions): Promise<void> {
    const copy = opts.initialCopy ?? 'all';
    this.openState.set(opts);
    this.copyMode.set(copy);
    await this.fetchPdf(opts, copy);
  }

  async changeCopyMode(mode: 'all' | 'original'): Promise<void> {
    const opts = this.openState();
    if (!opts) return;
    this.copyMode.set(mode);
    await this.fetchPdf(opts, mode);
  }

  private async fetchPdf(opts: PdfPreviewOptions, copy: 'all' | 'original'): Promise<void> {
    const token = ++this.requestToken;
    this.loading.set(true);
    this.error.set('');
    this.revokeBlob();

    try {
      const blob = await opts.loadPdf(copy);
      if (token !== this.requestToken || !this.openState()) return;
      this.currentBlob = blob;
      this.blobUrl = URL.createObjectURL(blob);
      this.safeUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.blobUrl));
    } catch {
      if (token !== this.requestToken) return;
      this.error.set('ไม่สามารถโหลดตัวอย่างเอกสาร PDF ได้');
    } finally {
      if (token === this.requestToken) {
        this.loading.set(false);
      }
    }
  }

  openInNewTab(): void {
    if (!this.blobUrl) return;
    window.open(this.blobUrl, '_blank', 'noopener');
  }

  download(): void {
    if (!this.currentBlob) return;
    const url = URL.createObjectURL(this.currentBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = this.filename() || 'document.pdf';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  close(): void {
    this.requestToken++;
    this.openState.set(null);
    this.loading.set(false);
    this.error.set('');
    this.revokeBlob();
  }

  private revokeBlob(): void {
    this.safeUrl.set(null);
    this.currentBlob = null;
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
  }
}

@Component({
  selector: 'app-pdf-preview-modal',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    @if (svc.isOpen()) {
      <div class="pdf-modal-backdrop" (click)="svc.close()">
        <div
          class="pdf-modal-card"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="svc.title()"
          (click)="$event.stopPropagation()"
        >
          <header class="pdf-modal-header">
            <div class="pdf-modal-title-group">
              <div class="pdf-modal-file-icon">
                <app-icon name="file-text" [size]="18" />
              </div>
              <div class="pdf-modal-titles">
                <div class="pdf-modal-title">{{ svc.title() }}</div>
                <div class="pdf-modal-subtitle">{{ svc.filename() }}</div>
              </div>
            </div>

            <div class="pdf-modal-actions">
              @if (svc.showCopyToggle()) {
                <select
                  class="pdf-modal-select"
                  aria-label="เลือกชุดเอกสาร"
                  [ngModel]="svc.copyMode()"
                  (ngModelChange)="svc.changeCopyMode($event)"
                  [disabled]="svc.loading()"
                >
                  <option value="all">{{ svc.allCopyLabel() }}</option>
                  <option value="original">เฉพาะต้นฉบับ (1 ชุด)</option>
                </select>
              }

              <button
                type="button"
                class="button"
                [disabled]="svc.loading() || !svc.safeUrl()"
                (click)="svc.openInNewTab()"
              >
                <app-icon name="external-link" [size]="15" />
                <span>New tab</span>
              </button>

              <button
                type="button"
                class="button primary"
                [disabled]="svc.loading() || !svc.safeUrl()"
                (click)="svc.download()"
              >
                <app-icon name="download" [size]="15" />
                <span>Download</span>
              </button>

              <button
                type="button"
                class="icon-button"
                aria-label="ปิดหน้าต่าง"
                title="ปิด"
                (click)="svc.close()"
              >
                <app-icon name="x" [size]="18" />
              </button>
            </div>
          </header>

          <div class="pdf-modal-body">
            @if (svc.loading()) {
              <div class="pdf-modal-state">กำลังโหลดตัวอย่างเอกสาร PDF...</div>
            } @else if (svc.error()) {
              <div class="pdf-modal-state pdf-modal-error">{{ svc.error() }}</div>
            } @else if (svc.safeUrl()) {
              <iframe
                class="pdf-modal-frame"
                [src]="svc.safeUrl()"
                [title]="svc.title()"
              ></iframe>
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .pdf-modal-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1200;
        background: rgba(15, 23, 42, 0.62);
        backdrop-filter: blur(3px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .pdf-modal-card {
        width: min(1120px, 94vw);
        height: min(90vh, 920px);
        background: var(--mh-surface);
        border: 1px solid var(--mh-border);
        border-radius: 12px;
        box-shadow: var(--mh-shadow-lg);
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      .pdf-modal-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 18px;
        background: var(--mh-surface);
        border-bottom: 1px solid var(--mh-border);
        flex-wrap: wrap;
      }
      .pdf-modal-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .pdf-modal-file-icon {
        width: 34px;
        height: 34px;
        border-radius: 8px;
        background: var(--mh-primary-soft);
        color: var(--mh-primary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .pdf-modal-titles {
        min-width: 0;
      }
      .pdf-modal-title {
        font-size: 14px;
        font-weight: 700;
        color: var(--mh-ink);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pdf-modal-subtitle {
        font-size: 12px;
        color: var(--mh-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .pdf-modal-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .pdf-modal-select {
        width: auto;
        min-width: 170px;
        height: 34px;
        font-size: 12px;
      }
      .pdf-modal-body {
        flex: 1;
        min-height: 0;
        background: #323639;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .pdf-modal-frame {
        width: 100%;
        height: 100%;
        border: none;
        display: block;
        background: #525659;
      }
      .pdf-modal-state {
        color: #f1f5f9;
        font-size: 14px;
        padding: 24px;
        text-align: center;
      }
      .pdf-modal-error {
        color: #fecaca;
      }
    `,
  ],
})
export class PdfPreviewModalComponent {
  readonly svc = inject(PdfPreviewService);

  @HostListener('document:keydown.escape')
  onEsc(): void {
    if (this.svc.isOpen()) {
      this.svc.close();
    }
  }
}
