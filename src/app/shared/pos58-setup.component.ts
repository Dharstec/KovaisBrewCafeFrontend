import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { apiErrorMessage } from '../core/api/api-error';
import { printErrorMessage, ReceiptPrintService } from '../core/services/receipt-print.service';

@Component({
  selector: 'app-pos58-setup',
  standalone: true,
  template: `
    <button type="button" [disabled]="disabled || printer.connectingUsb" (click)="activate()"
            [title]="printBill ? 'Print now and remember direct printing' : 'Save the Windows POS-58 USB printer on this device. No test receipt will print.'">
      @if (printBill) {
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
             stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 8V3h12v5m0 9h2a2 2 0 0 0 2-2v-5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h2M6 14h12v7H6zm12-3h.01"/>
        </svg>
      }
      {{ printer.connectingUsb ? 'Connecting…' : printBill ? 'Print directly' : 'Use AT POS USB' }}
    </button>
    @if (error) { <span role="alert">{{ error }}</span> }
  `,
  styles: [`
    :host { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; max-width: 100%; }
    button {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      font: inherit; font-weight: 600; font-size: 13px; border: 0; border-radius: 8px;
      color: var(--action-fg); background: var(--action-bg); padding: 8px 14px; min-height: 40px;
      white-space: nowrap;
    }
    :host(.primary) button { width: 100%; min-height: 44px; font-size: 14px; }
    button:enabled:hover { filter: brightness(.92); }
    button:disabled { opacity: .65; cursor: wait; }
    span { color: var(--color-danger); font-size: 13px; flex-basis: 100%; overflow-wrap: anywhere; }
  `],
})
export class Pos58SetupComponent {
  readonly printer = inject(ReceiptPrintService);
  @Input() disabled = false;
  @Input() printBill = false;
  @Output() activated = new EventEmitter<void>();
  error = '';

  async activate() {
    if (this.disabled || this.printer.connectingUsb) return;
    this.error = '';
    try {
      await this.printer.activatePos58();
      this.activated.emit();
    } catch (e) {
      if (this.printBill) {
        this.error = printErrorMessage(e, this.printer.windowsApp
          ? 'Check the USB cable or choose the printer in Settings. You can skip and reprint later.'
          : 'Direct printing is unavailable. Check the setup below or print in your browser.');
      } else {
        this.error = apiErrorMessage(e, this.printer.windowsApp
          ? 'Check the Windows print queue and USB cable.'
          : 'Open Start Printer.bat on the billing PC and try again.');
      }
    }
  }
}
