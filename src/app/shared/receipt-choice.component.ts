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
        <span>Bill #{{ printer.pendingBill() }} · Saved</span>
        <button type="button" aria-label="Close without printing" [disabled]="printer.connectingUsb"
                (click)="cancel()" autofocus>×</button>
      </header>
      <h2 id="route-title">How should this bill print?</h2>
      @if (printer.offerUsbSetup) {
        <p>Browser printing can feed a full 58 × 210 mm sheet. Direct USB sends just the receipt and two tear lines.</p>
        <section>
          <strong>AT POS · 58 mm USB</strong>
          <ol>
            <li><a [href]="kit" download>Download the Windows kit</a> on this PC and extract all files.</li>
            <li>Open <b>Start Printer.bat</b> and keep it running. Allow local network access if asked.</li>
          </ol>
          <app-pos58-setup class="primary" [printBill]="true"
                           (activated)="printer.finishPrinterChoice('usb')"></app-pos58-setup>
          <small>USB will be saved for future bills on this browser.</small>
        </section>
        <label><input #remember type="checkbox" [disabled]="printer.connectingUsb">
          Always use browser printing on this PC</label>
        @if (error) { <p role="alert">{{ error }}</p> }
        <footer>
          <button type="button" [disabled]="printer.connectingUsb" (click)="cancel()">Skip printing</button>
          <button type="button" [disabled]="printer.connectingUsb" (click)="browser(remember.checked)">Print in browser</button>
        </footer>
      } @else {
        <p>The active printer changed. Close this window and print from Completed after checking the printer.</p>
      }
    </dialog>
  `,
  styles: [`
    dialog {
      padding: 20px 24px 24px; width: min(440px, calc(100% - 24px)); margin: auto;
      max-height: calc(100dvh - 24px); overflow-y: auto; overscroll-behavior: contain;
      border: 0; border-radius: 16px; box-shadow: var(--shadow-xl); color: var(--text-primary);
      font: inherit; line-height: 1.5;
    }
    dialog::backdrop { background: rgba(12, 21, 41, .57); }
    header, footer, label { display: flex; align-items: center; gap: 10px; }
    header { justify-content: space-between; font-weight: 700; color: #166534; font-size: 13px; }
    button { padding: 10px; font-size: 13px; font-weight: 600; background: white; border-radius: 8px;
             border: 1px solid var(--color-border-md); color: var(--text-secondary); }
    button:hover { background: var(--color-bg); }
    button:disabled { opacity: .6; cursor: wait; }
    header button { border: 0; padding: 0; font-size: 22px; width: 32px; height: 32px; }
    h2 { font-size: 21px; margin: 8px 0; }
    p, ol { color: var(--text-secondary); }
    section { border: 1px solid #f1c6a5; background: #fff8f1; border-radius: 12px; margin: 16px 0; padding: 14px; }
    ol { padding-left: 20px; margin: 6px 0 12px; }
    li + li { margin-top: 6px; }
    a { color: #993605; font-weight: 600; }
    app-pos58-setup { width: 100%; }
    small { display: block; margin-top: 6px; text-align: center; color: #485467; }
    label { cursor: pointer; font-size: 13px; }
    input { width: 16px; height: 16px; accent-color: #ab410a; }
    footer { margin-top: 14px; }
    footer button { flex: 1; min-height: 42px; }
    [role=alert] { margin-top: 6px; color: #991b1b; }
    @media (max-width: 400px) { dialog { padding: 12px 16px 16px; } }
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
    } catch (error) {
      this.error = (error as Error).message;
    }
  }
}
