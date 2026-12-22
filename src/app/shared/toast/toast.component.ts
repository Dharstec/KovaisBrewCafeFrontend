import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ToastService, Toast } from '../../core/services/toast.service';

@Component({
  standalone: true,
  selector: 'app-toast',
  imports: [CommonModule],
  template: `
    <div class="toast-container" aria-live="polite">
      <div
        class="toast"
        [class]="'toast toast-' + t.type + (t.leaving ? ' leaving' : '')"
        *ngFor="let t of svc.toasts$ | async; trackBy: trackById">

        <svg class="toast-icon" aria-hidden="true" width="19" height="19" viewBox="0 0 24 24"
             fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"/>
          <path [attr.d]="icons[t.type]"/>
        </svg>

        <div class="toast-body">
          <div class="toast-title">{{ t.title }}</div>
          <div class="toast-msg" *ngIf="t.message">{{ t.message }}</div>
        </div>

        <button class="toast-close" aria-label="Dismiss notification" (click)="svc.dismiss(t.id)">✕</button>
      </div>
    </div>
  `
})
export class ToastComponent {
  svc = inject(ToastService);

  readonly icons = {
    success: 'm7 12 3 3 7-7',
    error: 'M9 9l6 6m0-6-6 6',
    warn: 'M12 7v6m0 3v.01',
    info: 'M12 11v5m0-9v.01'
  };

  trackById(_: number, t: Toast) { return t.id; }
}
