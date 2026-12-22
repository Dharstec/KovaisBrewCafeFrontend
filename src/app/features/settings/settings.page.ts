import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { PasswordFormComponent } from './password-form.component';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';
import {
  BridgeTarget, PrintMethod, PrinterSettings, PrinterSettingsService, defaultPrinterSettings
} from '../../core/services/printer-settings.service';
import { DOTS_PER_MM } from '../../core/services/receipt-raster';
import { BridgePrinter, isPos58Usb, pos58Settings, printerFault, WINDOWS_KIT } from '../../core/services/pos58';
import { Pos58SetupComponent } from '../../shared/pos58-setup.component';
import { ReceiptPrintService } from '../../core/services/receipt-print.service';
import { DEFAULT_COLUMNS, PaperWidth } from '../../core/services/printer.service';

type SettingsTab = 'printer' | 'account';
type BridgeState = 'unknown' | 'checking' | 'ok' | 'down';

@Component({
  standalone: true,
  selector: 'app-settings-page',
  imports: [CommonModule, FormsModule, Pos58SetupComponent, PasswordFormComponent],
  templateUrl: './settings.page.html',
  styleUrls: ['./settings.page.scss']
})
export class SettingsPage implements OnInit {

  private route      = inject(ActivatedRoute);
  private router     = inject(Router);
  private destroyRef = inject(DestroyRef);
  private store      = inject(PrinterSettingsService);
  private toast      = inject(ToastService);
  readonly receiptPrint = inject(ReceiptPrintService);
  readonly desktop = this.receiptPrint.desktop;
  readonly windowsApp = this.receiptPrint.windowsApp;

  readonly isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  readonly kit = WINDOWS_KIT;
  readonly siteOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  tab: SettingsTab = 'printer';

  /* ══════════════ printer (this device) ══════════════ */
  readonly methods: { key: PrintMethod; title: string; text: string }[] = this.desktop ? [
    { key: 'bridge', title: this.windowsApp ? 'Direct printing' : 'Print Bridge',
      text: this.windowsApp ? 'Print straight to a Windows receipt printer. Adjust paper feed and copies.' : 'Send ESC/POS to a local or network printer through Print Bridge.' },
    { key: 'browser', title: 'System print dialog', text: 'Choose a printer and paper size when printing.' },
    { key: 'none', title: 'No printing', text: 'Save bills without printing receipts.' },
  ] : [
    { key: 'bridge',  title: 'Print Bridge (Windows / Mac)', text: 'Adjust tear space over USB or LAN. Keep the full café design on compatible 58 mm USB printers.' },
    { key: 'rawbt',   title: 'RawBT (Android tablet / phone)',  text: 'Free RawBT app sends the receipt to a Bluetooth, USB or Wi-Fi printer.' },
    { key: 'browser', title: 'Browser print dialog',            text: 'Print the café logo and rupee symbol using the installed driver.' },
    { key: 'none',    title: 'Do not print on this device',     text: 'For the owner’s phone or a back-office laptop.' },
  ];
  readonly columnOptions = [
    { value: 32, label: '32 — 58 mm paper' },
    { value: 42, label: '42 — 80 mm, small font printers' },
    { value: 48, label: '48 — 80 mm paper (most printers)' },
  ];

  s: PrinterSettings = this.copy(this.store.value);
  targetType: BridgeTarget['type'] = 'system';
  targetName = '';
  targetHost = '';
  targetPort = 9100;

  bridgeState: BridgeState = 'unknown';
  bridgeInfo = '';
  bridgePrinterList: BridgePrinter[] = [];
  loadingPrinters = false;
  testing = false;
  previewing = false;
  sample?: { url: string; paper: PaperWidth; pageMm: number; imageMm: number };
  readonly isWindows = this.windowsApp || (typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent));
  listError = '';
  printError = '';
  printResult = '';
  saveError = '';
  private listed = false;
  private connectionId = 0;

  ngOnInit() {
    this.readTarget(this.s.target);
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(q => {
      this.tab = q.get('tab') === 'account' ? 'account' : 'printer';
    });
    if (this.tab === 'printer' && this.nativeQueue) void this.listPrinters();
  }

  setTab(tab: SettingsTab) {
    this.tab = tab;
    this.router.navigate([], { relativeTo: this.route, queryParams: { tab }, replaceUrl: true });
  }

  /* ══════════════ printer ══════════════ */
  private copy(s: PrinterSettings): PrinterSettings {
    return { ...s, target: { ...s.target } as BridgeTarget };
  }

  private readTarget(t: BridgeTarget) {
    this.targetType = t.type;
    if (t.type === 'network') { this.targetHost = t.host; this.targetPort = t.port; }
    else { this.targetName = t.name; }
  }

  /** The settings as edited on screen (not saved yet). */
  private composed(): PrinterSettings {
    const target: BridgeTarget = this.targetType === 'network'
      ? { type: 'network', host: this.targetHost.trim(), port: Number(this.targetPort) || 9100 }
      : { type: 'system', name: this.targetName.trim() };
    return { ...this.s, target };
  }

  get dirty(): boolean {
    return JSON.stringify(this.composed()) !== JSON.stringify(this.store.value);
  }

  get discovering(): boolean {
    return this.bridgeState === 'checking' || this.loadingPrinters;
  }

  get usb58(): boolean {
    return this.s.method === 'bridge' && this.targetType === 'system' && this.s.paper === 58;
  }

  get nativeQueue(): boolean {
    return this.windowsApp && this.s.method === 'bridge' && this.targetType === 'system';
  }

  get missingPrinter(): boolean {
    return this.s.method === 'bridge' && !(this.targetType === 'system' ? this.targetName : this.targetHost).trim();
  }

  // Always show the saved queue separately from pending changes.
  get savedMethod(): string {
    const { method, target, keepBrowser, paper } = this.store.value;
    if (this.windowsApp && method === 'browser' && !keepBrowser && paper === 58) return 'Ask on first print';
    if (method === 'bridge') return target.type === 'system' ? 'Direct USB · ' + target.name : target.host;
    return this.methods.find(m => m.key === method)?.title || '';
  }

  get selectedQueue(): BridgePrinter | undefined {
    return this.bridgePrinterList.find(p => p.name === this.targetName);
  }

  get printerIssue(): string {
    if (this.nativeQueue && this.listError) return this.listError;
    if (this.s.method !== 'bridge' || this.targetType !== 'system' || !this.listed) return '';
    if (!this.bridgePrinterList.length) return 'No printers found. Check the USB cable and Windows printer driver.';
    if (!this.targetName) return '';
    const queue = this.selectedQueue;
    if (!queue) return 'This printer is no longer listed in Windows. Choose a printer or check the USB cable.';
    return printerFault(queue);
  }

  resetConnection() {
    this.connectionId++;
    this.sample = undefined;
    this.bridgeState = 'unknown';
    this.bridgeInfo = this.listError = this.printError = this.printResult = '';
    this.listed = this.loadingPrinters = false;
    this.bridgePrinterList = [];
  }

  /** Change only the draft. The cashier can check the queue and test it before saving. */
  async setupPos58() {
    if (this.discovering) return;
    this.s = pos58Settings(this.s, this.windowsApp);
    this.readTarget(this.s.target);
    this.resetConnection();
    await this.checkBridge();
  }

  setMethod(m: PrintMethod) {
    if (this.s.method === m) return;
    if (this.windowsApp && m === 'bridge' && this.s.paper === 58 && !this.targetName && this.targetType === 'system') {
      void this.setupPos58();
      return;
    }
    this.resetConnection();
    this.s.method = m;
    if (m === 'bridge') void this.checkBridge();
  }

  setTarget(type: BridgeTarget['type']) {
    if (this.targetType === type) return;
    this.targetType = type;
    this.resetConnection();
    if (this.nativeQueue) void this.listPrinters();
  }

  onPaperChange(width: number) {
    const paper: PaperWidth = width === 80 ? 80 : 58;
    this.sample = undefined;
    this.s.paper = paper;
    this.s.columns = DEFAULT_COLUMNS[paper];
  }

  savePrinter() {
    if (this.nativeQueue && (this.discovering || this.printerIssue)) return;
    const next = this.composed();
    if (next.method === 'bridge' && next.target.type === 'system' && !next.target.name) {
      this.toast.warn('Choose a USB printer', 'Use Find printers or enter its name.');
      return;
    }
    if (next.method === 'bridge' && next.target.type === 'network' && !next.target.host) {
      this.toast.warn('Enter the printer’s IP address', 'e.g. 192.168.1.50 (printed on the printer’s self-test page).');
      return;
    }
    if (this.store.save(next) === false) {
      this.saveError = 'Could not save printer settings. Check the available storage on this device.';
      this.toast.error('Printer settings were not saved', this.saveError);
      return;
    }
    this.saveError = '';
    this.s = this.copy(this.store.value);
    this.readTarget(this.s.target);
    this.toast.success('Printer settings saved', 'Saved on this device only.');
  }

  usbActivated() {
    this.resetConnection();
    this.saveError = '';
    this.s = this.copy(this.store.value);
    this.readTarget(this.s.target);
    this.printResult = this.windowsApp
      ? 'Direct USB saved. Receipts will print with no extra feed.'
      : 'Direct USB saved. Future bills skip the browser print dialog. No test needed.';
  }

  resetPrinter() {
    this.resetConnection();
    this.saveError = '';
    this.s = this.copy(defaultPrinterSettings());
    this.readTarget(this.s.target);
  }

  async togglePreview() {
    if (this.previewing || this.testing) return;
    if (this.sample) {
      this.sample = undefined;
      return;
    }
    const draft = this.composed();
    this.previewing = true;
    this.printError = this.printResult = '';
    try {
      const { dots, pageMm } = await this.receiptPrint.previewReceipt(draft);
      if (draft.paper !== this.s.paper || draft.method !== this.s.method) return;
      const canvas = document.createElement('canvas');
      canvas.width = dots.width;
      canvas.height = dots.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Cannot display the preview on this device.');
      context.putImageData(dots, 0, 0);
      this.sample = {
        url: canvas.toDataURL(), paper: draft.paper, pageMm: Math.ceil(pageMm),
        imageMm: Math.ceil(dots.height / DOTS_PER_MM),
      };
    } catch (e) {
      this.printError = apiErrorMessage(e, 'Could not preview this receipt.');
    } finally {
      this.previewing = false;
    }
  }

  async testPrint() {
    if (this.previewing || this.testing || this.discovering || this.missingPrinter || this.printerIssue) return;
    this.testing = true;
    this.printError = this.printResult = '';
    const job = this.composed();
    try {
      await this.receiptPrint.printTest(job);
      if (job.method === 'bridge') {
        const printer = job.target.type === 'system' ? job.target.name : job.target.host;
        this.printResult = `Test sent to ${printer}. Check the paper before saving. If nothing printed, check the queue before retrying.`;
      } else if (job.method === 'browser') {
        this.printResult = this.desktop ? 'Print dialog closed. Check the output before saving.' :
          'Browser dialog closed. If there is a gap, check the paper settings before printing again.';
      } else if (job.method === 'rawbt') {
        this.printResult = 'Test sent to RawBT. Check the receipt before saving.';
      }
    } catch (e) {
      this.printError = apiErrorMessage(e, 'The printer did not answer.');
    } finally {
      this.testing = false;
    }
  }

  async checkBridge() {
    if (this.discovering) return;
    if (this.nativeQueue) return this.listPrinters();
    this.resetConnection();
    const id = this.connectionId;
    this.bridgeState = 'checking';
    try {
      const h = await this.receiptPrint.bridgeHealth(this.composed());
      if (id !== this.connectionId) return;
      this.bridgeState = 'ok';
      this.bridgeInfo = `Print Bridge ${h.version} connected`;
      if (this.s.method === 'bridge' && this.targetType === 'system') await this.listPrinters();
    } catch (e) {
      if (id !== this.connectionId) return;
      this.bridgeState = 'down';
      this.bridgeInfo = apiErrorMessage(e, 'Print Bridge is not answering.');
    }
  }

  async listPrinters() {
    if (this.discovering) return;
    const id = this.connectionId;
    this.loadingPrinters = true;
    this.listed = false;
    this.listError = '';
    this.bridgePrinterList = [];
    try {
      const printers = await this.receiptPrint.bridgePrinters(this.composed());
      if (id !== this.connectionId) return;
      this.bridgePrinterList = printers;
      this.listed = true;
      // An office printer or "Microsoft Print to PDF" may be the only queue.
      // Leave the choice to the cashier unless the 58 mm USB match is unique.
      if (!this.targetName && this.usb58) {
        const matches = this.bridgePrinterList.filter(isPos58Usb);
        if (matches.length === 1) this.targetName = matches[0].name;
      }
    } catch (e) {
      if (id === this.connectionId) this.listError = apiErrorMessage(e, 'Cannot read the Windows printer list.');
    } finally {
      if (id === this.connectionId) this.loadingPrinters = false;
    }
  }
}
