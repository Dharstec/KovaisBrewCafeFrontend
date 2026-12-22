import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { ReceiptPrintService } from '../core/services/receipt-print.service';
import { WINDOWS_KIT } from '../core/services/pos58';
import { Pos58SetupComponent } from './pos58-setup.component';

/** On a Windows till, a fixed sheet can waste paper even at zero CSS margins. */
@Component({
  selector: 'app-receipt-choice',
  standalone: true,
  imports: [Pos58SetupComponent],
  template: `
    <dialog #dialog aria-labelledby="route-title" (cancel)="cancel()" (keydown)="onKey($event)">
      <header>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
             stroke-linecap="round" stroke-linejoin="round" stroke-width="2">
          <circle cx="12" cy="12" r="9.5"/>
          <path d="m8 12 3 3 5-6"/>
        </svg>
        <span>{{ printer.pendingBill() === 'report' ? 'Day close report' : 'Bill #' + printer.pendingBill() + ' saved' }}</span>
        <button type="button" aria-label="Close without printing" [disabled]="printer.connectingUsb"
                (click)="cancel()" autofocus>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
               stroke="currentColor" stroke-linecap="round" stroke-width="2">
            <path d="M6 6l12 12M6 18 18 6"/>
          </svg>
        </button>
      </header>
      <h2 id="route-title">{{ printer.pendingBill() === 'report' ? 'Print report' : 'Print receipt' }}</h2>
      @if (printer.offerUsbSetup) {
        @if (printer.windowsApp) {
          <p>Connect the receipt printer by USB. Direct printing remembers it for the next bill and adds no extra lines.</p>
        } @else {
          <p>Direct printing saves paper and becomes the default on this device.</p>
        }
        <app-pos58-setup class="primary" [printBill]="true"
                         (activated)="printer.finishPrinterChoice('usb')"></app-pos58-setup>
        @if (!printer.windowsApp) {
          <details>
            <summary>Set up direct printing</summary>
            <p><a [href]="kit" download>Download the Windows kit</a> and extract all files.
              Open <b>Start Printer.bat</b> and keep it running. Allow local network access if asked.</p>
          </details>
        }
        <button type="button" class="browser" [disabled]="printer.connectingUsb"
                (click)="browser(remember.checked)">{{ printer.windowsApp ? 'Use Windows print dialog' : 'Print in browser' }}</button>
        <label><input #remember type="checkbox" [disabled]="printer.connectingUsb">
          {{ printer.windowsApp ? 'Always use the Windows print dialog' : 'Always print in this browser' }}</label>
        @if (error) { <p role="alert">{{ error }}</p> }
        <footer>
          <button type="button" [disabled]="printer.connectingUsb" (click)="cancel()">Skip printing</button>
        </footer>
      } @else {
        <p>Printer settings changed. Check your settings before printing again.</p>
      }
    </dialog>
  `,
  styles: [`
    dialog {
      margin: auto; padding: 20px 24px 12px; width: min(396px, calc(100% - 24px));
      max-height: calc(100dvh - 24px); overflow-y: auto; overscroll-behavior: contain;
      border: 1px solid var(--color-border); border-radius: 16px; box-shadow: var(--shadow-lg);
      background: var(--color-surface); color: var(--text-primary); font: inherit; line-height: 1.5;
    }
    dialog::backdrop { background: rgba(8, 19, 16, .48); }
    header, label, button { display: flex; align-items: center; gap: 8px; }
    header { font-size: 13px; font-weight: 600; color: var(--color-success); }
    button {
      justify-content: center; min-height: 44px; width: 100%; border: 0; border-radius: 8px;
      color: var(--text-secondary); background: transparent; font-size: 14px; font-weight: 600;
    }
    button:enabled:hover { background: var(--color-bg); }
    button:disabled { opacity: .6; cursor: wait; }
    header button { margin: -4px 0 -4px auto; width: 36px; min-height: 36px; color: var(--text-muted); }
    h2 { font-size: 22px; letter-spacing: -.025em; margin: 12px 0 6px; }
    p { color: var(--text-secondary); }
    app-pos58-setup { width: 100%; margin-top: 20px; }
    details { margin-bottom: 12px; font-size: 13px; }
    summary { cursor: pointer; color: var(--brand-primary); text-align: center; padding: 10px 0; font-weight: 600; }
    details p { border-radius: 8px; padding: 12px; background: var(--color-bg); }
    a { color: var(--brand-primary); font-weight: 600; text-decoration: underline; }
    .browser { border: 1px solid var(--color-border-md); color: var(--text-primary); }
    app-pos58-setup + .browser { margin-top: 10px; }
    label { cursor: pointer; font-size: 13px; justify-content: center; min-height: 42px; color: var(--text-secondary); }
    input { width: 16px; height: 16px; accent-color: var(--brand-primary); }
    [role=alert] { font-size: 13px; color: var(--color-danger); }
    footer { border-top: 1px solid var(--color-border); margin-top: 8px; padding-top: 8px; }
    @media (max-width: 400px) { dialog { padding: 16px 16px 8px; } }
  `],
})
export class ReceiptChoiceComponent implements AfterViewInit, OnDestroy {
  @ViewChild('dialog') dialog!: ElementRef<HTMLDialogElement>;
  readonly printer = inject(ReceiptPrintService);
  readonly kit = WINDOWS_KIT;
  error = '';

  ngAfterViewInit(): void { this.dialog.nativeElement.showModal(); }

  ngOnDestroy(): void {
    this.dialog.nativeElement.close();
    this.printer.finishPrinterChoice('cancel');
  }

  onKey(event: KeyboardEvent): void {
    // Keep cashier shortcuts from reaching the cart behind the modal.
    event.stopPropagation();
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') event.preventDefault();
    if (event.key === 'Escape' && this.printer.connectingUsb) event.preventDefault();
  }

  cancel(): void { this.printer.finishPrinterChoice('cancel'); }

  browser(remember: boolean): void {
    try {
      this.printer.finishPrinterChoice('browser', remember);
    } catch {
      this.error = 'Could not save this choice. Uncheck the box to print once.';
    }
  }
}
