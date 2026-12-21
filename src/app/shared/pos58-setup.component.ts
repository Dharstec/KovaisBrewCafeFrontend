import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { apiErrorMessage } from '../core/api/api-error';
import { ReceiptPrintService } from '../core/services/receipt-print.service';
import { ToastService } from '../core/services/toast.service';

@Component({
  selector: 'app-pos58-setup',
  standalone: true,
  template: `
    <button type="button" [disabled]="disabled || printer.connectingUsb" (click)="activate()"
            [title]="printBill ? 'Save the USB printer and print this bill once' : 'Save the Windows POS-58 USB printer for this browser. No test receipt will print.'">
      {{ printer.connectingUsb ? 'Checking USB…' : printBill ? 'Use USB & print bill' : 'Use AT POS USB' }}
    </button>
    @if (error && !compact) { <span role="alert">{{ error }}</span> }
  `,
  styles: [`
    :host { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; max-width: 100%; }
    button {
      font: inherit; font-weight: 700; font-size: 12px; border: 1px solid #a33e09; border-radius: 8px;
      color: #fff; background: #ab410a; padding: 6px 10px; min-height: 32px; white-space: nowrap;
    }
    :host(.primary) button { width: 100%; padding: 11px 16px; font-size: 14px; }
    button:hover { background: #8a3105; }
    button:disabled { opacity: .65; cursor: wait; }
    span { color: #991b1b; font-size: 13px; flex-basis: 100%; overflow-wrap: anywhere; }
  `],
})
export class Pos58SetupComponent {
  readonly printer = inject(ReceiptPrintService);
  private toast = inject(ToastService);
  @Input() disabled = false;
  @Input() compact = false;
  @Input() printBill = false;
  @Output() activated = new EventEmitter<void>();
  error = '';

  async activate() {
    if (this.disabled || this.printer.connectingUsb) return;
    this.error = '';
    try {
      const name = await this.printer.activatePos58();
      this.activated.emit();
      this.toast.success('Direct USB saved', name + ' · 58 mm. Future bills skip the browser print dialog.');
    } catch (e) {
      this.error = apiErrorMessage(e, 'Open Start Printer.bat on the billing PC and try again.');
      if (this.compact) this.toast.error('USB setup failed', this.error);
    }
  }
}
