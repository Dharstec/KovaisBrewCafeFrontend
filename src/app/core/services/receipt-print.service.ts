import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { desktop } from '../desktop';
import { firstValueFrom } from 'rxjs';
import { AuthApi, sessionContext } from '../api/auth.api';
import { BillApi } from '../api/bill.api';
import { Bill } from '../models/bill.model';
import { rasterCommands, renderReceiptRaster } from './receipt-raster';
import { PrintHostService, PrintJob } from '../../shared/print-host/print-host.service';
import { PrinterService, PrintDoc, ReceiptShop, ReceiptSource, ReceiptView } from './printer.service';
import { PrinterSettings, PrinterSettingsService } from './printer-settings.service';
import { ShopProfileService } from './shop-profile.service';
import { BridgePrinter, isPos58Usb, pos58Settings, printerFault } from './pos58';

export const PRINT_DESKTOP = new InjectionToken<typeof desktop>('Desktop printer', { factory: () => desktop });
type Session = ReturnType<typeof sessionContext>;

/** Keep Windows queue names and raw service responses inside Printer settings. */
export function printErrorMessage(error: unknown, fallback = 'Check the print queue before retrying.'): string {
  const message = error instanceof Error ? error.message : '';
  if (/paper\s*out|out of paper/i.test(message)) return 'Load a new paper roll and check the print queue.';
  if (/paper\s*jam/i.test(message)) return 'Clear the paper jam and check the print queue.';
  if (/door\s*open|paper cover/i.test(message)) return 'Close the printer cover and check the print queue.';
  if (/offline/i.test(message)) return 'The printer is offline. Check the power and connection.';
  if (/paused/i.test(message)) return 'Printing is paused. Resume the print queue.';
  if (/wait for USB setup/i.test(message)) return 'Wait for printer setup to finish.';
  if (/finish choosing a printer/i.test(message)) return 'Choose how to print the previous bill first.';
  if (/account or shop changed/i.test(message)) return 'Check the active shop and reopen the bill or report.';
  if (/settings changed|choose the receipt printer|no longer installed|Android only|unknown print method/i.test(message)) {
    return 'Check the print method in Printer settings.';
  }
  return fallback;
}

/** A bill from the API, in the shape the receipt is built from. */
export function billToReceiptSource(bill: Bill, duplicate = false): ReceiptSource {
  return {
    id          : bill.id,
    tokenNo     : bill.token_no,
    orderType   : bill.order_type,
    createdAt   : bill.created_at,
    customerName: bill.customer_name,
    cashier     : bill.completed_by_name || bill.created_by_name,
    paymentMode : bill.payment_mode,
    cashAmount  : bill.cash_amount,
    upiAmount   : bill.upi_amount,
    cardAmount  : bill.card_amount,
    cashTendered: bill.cash_tendered,
    couponCode  : bill.coupon_code,
    items       : bill.items || [],
    grandTotal  : bill.grand_total,
    status      : bill.status,
    duplicate,
  };
}

/**
 * Prints receipts the way this device is set up to (Settings → Printer):
 * the Windows desktop spooler, print dialog, Print Bridge, or RawBT.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptPrintService {

  readonly desktop = inject(PRINT_DESKTOP);
  readonly windowsApp = this.desktop?.platform === 'win32';
  private printer  = inject(PrinterService);
  private settings = inject(PrinterSettingsService);
  private shops    = inject(ShopProfileService);
  private host     = inject(PrintHostService);
  private bills    = inject(BillApi);
  private auth     = inject(AuthApi);

  private checkSession(session: Session, billShopId?: number): void {
    if (!this.auth.isLoggedIn() || !this.auth.isCurrentSession(session) ||
        (billShopId != null && Number(billShopId) !== this.auth.getCurrentShopId())) {
      throw new Error('The account or shop changed. Reopen the bill or report.');
    }
  }

  // Hold only the print request. Checkout is complete and the bill remains in Completed.
  private readonly choice = signal<number | 'report' | null>(null);
  readonly pendingBill = this.choice.asReadonly();
  private finishChoice?: (settings: PrinterSettings | null) => void;

  private choosePrinter(id: number | 'report'): Promise<PrinterSettings | null> {
    return new Promise(resolve => {
      this.finishChoice = resolve;
      this.choice.set(id);
    });
  }

  /** Only an explicit choice can release the pending bill. Closing never prints. */
  finishPrinterChoice(method: 'browser' | 'usb' | 'cancel', rememberBrowser = false): void {
    if (!this.finishChoice || (this.connecting && method !== 'cancel')) return;
    const current = this.settings.value;
    let selected: PrinterSettings | null = null;
    if (method === 'usb' && this.direct58Name) selected = current;
    if (method === 'browser' && this.offerUsbSetup) {
      if (rememberBrowser && !current.keepBrowser && !this.settings.save({ ...current, keepBrowser: true })) {
        throw new Error('Could not remember browser printing. Uncheck the box to print once.');
      }
      selected = this.settings.value;
    }
    const release = this.finishChoice;
    this.finishChoice = undefined;
    this.choice.set(null);
    release(selected);
  }

  /** False when this device is set to never print. */
  get enabled(): boolean {
    return this.settings.value.method !== 'none';
  }

  /** Windows browser printing can feed the full fixed 58 × 210 mm sheet. */
  get offerUsbSetup(): boolean {
    const s = this.settings.value;
    return s.method === 'browser' && s.paper === 58 &&
      (this.windowsApp || (typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)));
  }

  get direct58Name(): string {
    const s = this.settings.value;
    return s.method === 'bridge' && s.paper === 58 && s.target.type === 'system' ? s.target.name : '';
  }

  private connecting = false;
  get connectingUsb(): boolean { return this.connecting; }

  /** Cashier-requested switch. No test, bill, drawer or automatic browser retry. */
  async activatePos58(): Promise<string> {
    if (this.connecting) throw new Error('USB setup is already in progress.');
    this.connecting = true;
    try {
      return await this.connectPos58();
    } finally {
      this.connecting = false;
    }
  }

  private async connectPos58(): Promise<string> {
    const current = this.settings.value;
    if (current.method !== 'browser' || current.paper !== 58) {
      throw new Error('Printer settings changed. Check the active printer before continuing.');
    }
    const next = pos58Settings(current, true);
    const health = await this.bridgeHealth(next);
    if (health.platform !== 'win32') throw new Error('Start the Windows printer kit on this billing PC.');
    const queues = (await this.bridgePrinters(next)).filter(isPos58Usb);
    if (queues.length !== 1) {
      throw new Error(queues.length
        ? 'Multiple POS-58 printers found. Choose the correct USB printer in Printer settings.'
        : 'No POS-58 found on a USB port. Check the cable and printer name in Windows or select it manually in Printer settings.');
    }
    const queue = queues[0];
    const problem = printerFault(queue);
    if (problem) throw new Error(problem);
    if (!/^(Normal|Idle|Ready|Printing|Processing|Busy|0)$/i.test(queue.status?.trim() || '')) {
      throw new Error('Cannot confirm the printer status. Check the Windows queue or choose the printer manually.');
    }
    if (this.settings.value !== current) {
      throw new Error('Printer settings changed during setup. Check the active printer before continuing.');
    }
    next.target = { type: 'system', name: queue.name };
    if (!this.settings.save(next)) throw new Error('Could not save the USB printer. Allow site storage on this PC.');
    return queue.name;
  }

  get autoPrint(): boolean {
    return this.enabled && this.settings.value.autoPrint;
  }

  /**
   * Print a bill's receipt. A bill printed before comes out marked
   * DUPLICATE. Throws an Error with a message for the cashier on failure.
   */
  async printBill(bill: Bill): Promise<{ printed: boolean; duplicate: boolean }> {
    if (this.connecting) throw new Error('Wait for USB setup to finish, then print this bill from Completed.');
    if (this.finishChoice) throw new Error('Finish choosing a printer for the previous bill first.');
    const current = this.settings.value;
    if (current.method === 'none') return { printed: false, duplicate: false };
    const session = sessionContext();
    this.checkSession(session, bill.shop_id);
    const s = this.offerUsbSetup && !current.keepBrowser ? await this.choosePrinter(bill.id) : current;
    if (!s) return { printed: false, duplicate: false };

    this.checkSession(session);
    const shop = await this.shops.receipt();
    this.checkSession(session);
    if (s !== this.settings.value) throw new Error('Printer settings changed. Check the active printer before printing.');
    const duplicate = s.markDuplicates && (bill.print_count || 0) > 0;
    const view = this.printer.toReceiptView(billToReceiptSource(bill, duplicate));
    await this.sendReceipt(view, shop, s);

    // Record the handoff only after the print method accepts the request.
    // A failed audit update must not trigger another physical copy.
    if (!this.auth.isCurrentSession(session)) return { printed: true, duplicate };
    try {
      const res = await firstValueFrom(this.bills.markPrinted(bill.id));
      bill.print_count = res.print_count;
    } catch {
      bill.print_count = (bill.print_count || 0) + 1;
    }
    return { printed: true, duplicate };
  }

  /** Print a report (the day close) on the receipt printer. */
  async printDoc(doc: PrintDoc): Promise<void> {
    if (this.connecting) throw new Error('Wait for USB setup to finish before printing.');
    if (this.finishChoice) throw new Error('Finish choosing a printer for the previous bill first.');
    const current = this.settings.value;
    const session = sessionContext();
    const s = this.windowsApp && this.offerUsbSetup && !current.keepBrowser ? await this.choosePrinter('report') : current;
    if (!s) return;
    if (s.method === 'none') throw new Error('This device is set not to print. Change it under Settings → Printer.');
    this.checkSession(session);
    const shop = await this.shops.receipt();
    this.checkSession(session);
    if (s !== this.settings.value) throw new Error('Printer settings changed. Check the active printer before printing.');
    if (s.method === 'browser' || this.graphics(s)) {
      await this.sendLayout({ kind: 'doc', doc, shop, paper: s.paper }, s);
      return;
    }
    await this.sendBytes(this.printer.buildDocBytes(doc, this.escPos(s, shop, false)), s, 1);
  }

  private graphics(s: PrinterSettings): boolean {
    return s.method === 'bridge' && s.target.type === 'system' && s.paper === 58 && s.matchBrowser;
  }

  /** Short paper check. A full sample is available on screen without printing. */
  async printTest(s: PrinterSettings): Promise<void> {
    if (this.connecting) throw new Error('Wait for USB setup to finish before testing.');
    if (s.method === 'none') throw new Error('Choose how this device prints first.');
    const session = sessionContext();
    const shop = await this.shops.receipt();
    this.checkSession(session);
    if (s.method === 'browser' || this.graphics(s)) {
      const label = s.method !== 'browser' ? 'USB TEST' : this.desktop ? 'SYSTEM TEST' : 'BROWSER TEST';
      await this.sendLayout({ kind: 'test', label, shop, paper: s.paper }, s);
      return;
    }
    await this.sendBytes(this.printer.buildTestBytes(this.escPos(s, shop, false)), s, 1);
  }

  async previewReceipt(s: PrinterSettings) {
    const session = sessionContext();
    const shop = await this.shops.receipt();
    this.checkSession(session);
    const view = this.printer.toReceiptView({
      id: 'TEST', tokenNo: 7, orderType: 'TAKEAWAY', createdAt: new Date(), cashier: 'Test',
      paymentMode: 'CASH', cashTendered: 200,
      items: [
        { name: 'Filter Coffee', qty: 2, price: 30 },
        { name: 'Grilled Paneer Sandwich', qty: 1, price: 120 },
      ],
      grandTotal: 180,
    });
    return this.host.withJob({ kind: 'receipt', view, shop, paper: s.paper }, renderReceiptRaster);
  }

  /* ── Print Bridge ─────────────────────────────────────────── */

  async bridgeHealth(s: PrinterSettings = this.settings.value): Promise<{ version: string; platform: string }> {
    if (this.windowsApp && this.desktop && s.target.type === 'system') {
      return { version: this.desktop.version, platform: this.desktop.platform };
    }
    // On first use the cashier may need to answer a browser permission prompt.
    const body = await this.bridge(s, '/health', { method: 'GET' }, 30000);
    if (body.name !== 'kovais-print-bridge' || typeof body.version !== 'string' || typeof body.platform !== 'string') {
      throw new Error('The address did not return the café Print Bridge. Check the bridge address.');
    }
    return { version: body.version, platform: body.platform };
  }

  async bridgePrinters(s: PrinterSettings = this.settings.value): Promise<BridgePrinter[]> {
    if (this.windowsApp && this.desktop && s.target.type === 'system') return this.desktop.printers();
    const body = await this.bridge(s, '/printers', { method: 'GET' }, 20000);
    if (!Array.isArray(body.printers) || !body.printers.every((p: BridgePrinter) =>
      typeof p?.name === 'string' && p.name.trim() &&
      (p.port == null || typeof p.port === 'string') && (p.status == null || typeof p.status === 'string'))) {
      throw new Error('The printer list was incomplete. Run Check Printer.bat on the billing PC.');
    }
    return body.printers;
  }

  /* ── internals ────────────────────────────────────────────── */

  private async sendReceipt(view: ReceiptView, shop: ReceiptShop, s: PrinterSettings): Promise<void> {
    // The drawer opens for the first print of a bill paid (partly) in cash.
    const drawer = s.openDrawer && view.hasCash && !view.duplicate && !view.voided;
    if (s.method === 'browser' || this.graphics(s)) {
      await this.sendLayout({ kind: 'receipt', view, shop, paper: s.paper }, s, drawer, view.duplicate ? 1 : s.copies);
      return;
    }
    const bytes = this.printer.buildReceiptBytes(view, this.escPos(s, shop, drawer));
    await this.sendBytes(bytes, s, view.duplicate ? 1 : s.copies);
  }

  private escPos(s: PrinterSettings, shop: ReceiptShop, openDrawer: boolean) {
    return { shop, columns: s.columns, autoCut: s.autoCut, tearFeed: s.tearFeed, printLogo: s.method === 'bridge' && s.printLogo, openDrawer };
  }

  private async sendLayout(job: PrintJob, s: PrinterSettings, drawer = false, copies = 1): Promise<void> {
    const session = sessionContext();
    if (s.method === 'browser') {
      await this.host.withJob(job, () => this.printer.printPage(s.paper, s.useRollLength, () => this.checkSession(session)));
      return;
    }
    const { dots } = await this.host.withJob(job, renderReceiptRaster);
    this.checkSession(session);
    const bytes = this.printer.wrapRaster(rasterCommands(dots), this.escPos(s, job.shop, drawer));
    await this.sendBytes(bytes, s, copies);
  }

  private async sendBytes(bytes: Uint8Array, s: PrinterSettings, copies: number): Promise<void> {
    if (s.method === 'rawbt') {
      if (!this.printer.isAndroid()) {
        throw new Error('RawBT works on Android only. Choose another print method under Settings → Printer.');
      }
      // RawBT prints whatever it is handed: repeat the job for extra copies.
      const all = new Uint8Array(bytes.length * copies);
      for (let i = 0; i < copies; i++) all.set(bytes, i * bytes.length);
      this.printer.sendToRawBT(all);
      return;
    }
    if (s.method === 'bridge') {
      const t = s.target;
      if (t.type === 'system' ? !t.name : !t.host) {
        throw new Error('Choose the receipt printer under Settings → Printer.');
      }
      const data = this.printer.toBase64(bytes);
      // A rejected or timed-out Windows job may have spooled. Never fall
      // through to the web helper or dialog and accidentally send a second copy.
      const result = this.windowsApp && this.desktop && t.type === 'system'
        ? await this.desktop.print({ name: t.name, data, copies })
        : await this.bridge(s, '/print', {
            method: 'POST',
            body: JSON.stringify({ printer: t, data, copies }),
          }, copies * 30000 + 10000);
      if (result?.bytes !== bytes.byteLength || result.copies !== copies) {
        throw new Error('The printer helper did not confirm the full receipt. Check the print queue before retrying.');
      }
      return;
    }
    throw new Error('Unknown print method. Check Settings → Printer.');
  }

  private async bridge(s: PrinterSettings, path: string, init: RequestInit, timeoutMs: number): Promise<any> {
    if (typeof fetch === 'undefined') throw new Error('Printing is not available here.');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const headers: Record<string, string> = {};
    if (init.body) headers['Content-Type'] = 'application/json';
    if (s.bridgeToken) headers['X-Bridge-Token'] = s.bridgeToken;
    try {
      const response = await fetch(s.bridgeUrl + path, { ...init, headers, signal: ctrl.signal, cache: 'no-store' });
      const body = await response.json().catch(() => null);
      if (ctrl.signal.aborted) throw new Error('Timed out');
      if (!response.ok || body?.ok !== true) {
        if (typeof body?.message === 'string' && body.message) throw new Error(body.message);
        throw new Error(path === '/print'
          ? 'No valid print confirmation. Check the print queue before retrying.'
          : 'No valid reply from the café Print Bridge. Check the bridge address and run Check Printer.bat.');
      }
      return body;
    } catch (error) {
      if (ctrl.signal.aborted) {
        throw new Error(path === '/print'
          ? 'Print confirmation timed out. Check the print queue before retrying.'
          : 'Connection timed out. Allow local network access for this site and check again.');
      }
      if (!(error instanceof TypeError)) throw error;
      throw new Error(path === '/print'
        ? 'Print Bridge could not confirm this receipt. Check the print queue and Start Printer.bat before retrying.'
        : 'Cannot reach Print Bridge. Open Start Printer.bat, check the allowed site address and allow local network access for this site.');
    } finally {
      clearTimeout(timer);
    }
  }
}
