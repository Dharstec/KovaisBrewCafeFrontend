import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthApi, sessionContext } from '../../core/api/auth.api';
import { Shop, ShopApi, ShopUpdate } from '../../core/api/shop.api';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';
import {
  BridgeTarget, PrintMethod, PrinterSettings, PrinterSettingsService, defaultPrinterSettings
} from '../../core/services/printer-settings.service';
import { DOTS_PER_MM } from '../../core/services/receipt-raster';
import { BridgePrinter, isPos58Usb, pos58Settings, printerFault, WINDOWS_KIT } from '../../core/services/pos58';
import { Pos58SetupComponent } from '../../shared/pos58-setup.component';
import { ReceiptPrintService } from '../../core/services/receipt-print.service';
import { ShopProfileService, toReceiptShop } from '../../core/services/shop-profile.service';
import { DEFAULT_COLUMNS, PaperWidth, ReceiptShop } from '../../core/services/printer.service';

type SettingsTab = 'printer' | 'receipt' | 'account';
type BridgeState = 'unknown' | 'checking' | 'ok' | 'down';

const TABS: SettingsTab[] = ['printer', 'receipt', 'account'];

/**
 * Settings
 *  • Printer — how THIS device prints (kept in this browser)
 *  • Receipt — the shop details printed on every receipt (admin)
 *  • Account — change your own password
 */
@Component({
  standalone: true,
  selector: 'app-settings-page',
  imports: [CommonModule, FormsModule, Pos58SetupComponent],
  templateUrl: './settings.page.html',
  styleUrls: ['./settings.page.scss']
})
export class SettingsPage implements OnInit {

  private route      = inject(ActivatedRoute);
  private router     = inject(Router);
  private destroyRef = inject(DestroyRef);
  private store      = inject(PrinterSettingsService);
  private shopApi    = inject(ShopApi);
  private profile    = inject(ShopProfileService);
  private auth       = inject(AuthApi);
  private toast      = inject(ToastService);
  readonly receiptPrint = inject(ReceiptPrintService);
  readonly desktop = this.receiptPrint.desktop;
  readonly windowsApp = this.receiptPrint.windowsApp;

  readonly isSuperAdmin = this.auth.isSuperAdmin();
  get canEditOutlet() { return this.isSuperAdmin && this.auth.hasOutlet(); }
  readonly user = this.auth.getUser();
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

  /* ══════════════ receipt (shop) ══════════════ */
  shop: Shop | null = null;
  shopForm: Required<ShopUpdate> = this.blankShop();
  shopLoading = false;
  shopSaving = false;
  shopError = '';

  /* ══════════════ account ══════════════ */
  currentPassword = '';
  newPassword = '';
  confirmPassword = '';
  showPasswords = false;
  passwordSaving = false;
  passwordError = '';

  ngOnInit() {
    this.readTarget(this.s.target);
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(q => {
      const t = q.get('tab') as SettingsTab | null;
      this.openTab(t && TABS.includes(t) ? t : 'printer', false);
    });
    if (this.tab === 'printer' && this.nativeQueue) void this.listPrinters();
  }

  setTab(t: SettingsTab) {
    this.openTab(t, true);
  }

  private openTab(t: SettingsTab, updateUrl: boolean) {
    if (t === 'receipt' && !this.canEditOutlet) t = 'printer';
    this.tab = t;
    if (t === 'receipt' && !this.shop && !this.shopLoading) this.loadShop();
    if (updateUrl) {
      this.router.navigate([], { relativeTo: this.route, queryParams: { tab: t }, replaceUrl: true });
    }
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

  /* ══════════════ receipt (shop details) ══════════════ */
  private blankShop(): Required<ShopUpdate> {
    return { name: '', address: '', phone: '', gstin: '', fssai_no: '', receipt_title: '', receipt_footer: '', receipt_social: '' };
  }

  loadShop() {
    this.shopLoading = true;
    this.shopError = '';
    this.shopApi.current().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        this.shopLoading = false;
        this.shop = res.data;
        const d = res.data;
        this.shopForm = {
          name: d.name || '', address: d.address || '', phone: d.phone || '', gstin: d.gstin || '',
          fssai_no: d.fssai_no || '', receipt_title: d.receipt_title || '', receipt_footer: d.receipt_footer || '',
          receipt_social: d.receipt_social || '',
        };
      },
      error: err => {
        this.shopLoading = false;
        this.shopError = apiErrorMessage(err, 'Could not load the shop details.');
      }
    });
  }

  /** What the top and bottom of a receipt will say with the form as it is. */
  get preview(): ReceiptShop {
    return toReceiptShop({ ...this.shop, ...this.shopForm } as Partial<Shop>, this.user?.cafe_name);
  }

  saveShop() {
    const shop = this.shop;
    if (!shop || this.shopSaving || !this.canEditOutlet) return;
    const f = this.shopForm;
    if (!f.name.trim()) { this.shopError = 'The shop name is required.'; return; }
    const body: ShopUpdate = {
      name: f.name.trim(),
      address: f.address?.trim() || null,
      phone: f.phone?.trim() || null,
      gstin: f.gstin?.trim().toUpperCase() || null,
      fssai_no: f.fssai_no?.replace(/\s+/g, '') || null,
      receipt_title: f.receipt_title?.trim() || null,
      receipt_footer: f.receipt_footer?.trim() || null,
      receipt_social: f.receipt_social?.trim() || null,
    };
    this.shopSaving = true;
    this.shopError = '';
    const session = sessionContext();
    this.shopApi.update(shop.id, body).subscribe({
      next: res => {
        this.shopSaving = false;
        if (!this.auth.isCurrentSession(session)) return;
        this.shop = res.data;
        this.profile.remember(res.data);
        this.auth.notifyShopsChanged();
        this.toast.success('Receipt details saved', 'New receipts use them straight away.');
      },
      error: err => {
        this.shopSaving = false;
        this.shopError = apiErrorMessage(err, 'Could not save.');
      }
    });
  }

  /* ══════════════ account ══════════════ */
  get passwordProblem(): string {
    if (!this.newPassword) return '';
    if (this.newPassword.length < 8) return 'At least 8 characters.';
    if (this.newPassword.length > 72) return 'At most 72 characters.';
    if (this.newPassword === this.currentPassword) return 'Choose a password different from the current one.';
    if (this.confirmPassword && this.confirmPassword !== this.newPassword) return 'The two new passwords do not match.';
    return '';
  }

  get canChangePassword(): boolean {
    return !!this.currentPassword && this.newPassword.length >= 8 && this.newPassword === this.confirmPassword
      && !this.passwordProblem && !this.passwordSaving;
  }

  changePassword() {
    if (!this.canChangePassword) return;
    this.passwordSaving = true;
    this.passwordError = '';
    const session = sessionContext();
    this.auth.changePassword(this.currentPassword, this.newPassword).subscribe({
      next: res => {
        this.passwordSaving = false;
        if (!this.auth.isCurrentSession(session)) return;
        if (res.accessToken) this.auth.updateToken(res.accessToken);
        this.currentPassword = this.newPassword = this.confirmPassword = '';
        this.toast.success('Password changed', 'Your other devices have been signed out.');
      },
      error: err => {
        this.passwordSaving = false;
        this.passwordError = apiErrorMessage(err, 'Could not change the password.');
      }
    });
  }
}
