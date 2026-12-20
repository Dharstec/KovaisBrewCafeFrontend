import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { DEFAULT_COLUMNS, PaperWidth } from './printer.service';

/**
 * How THIS device prints. Saved in the browser (localStorage), because every
 * till has its own printer; signing out keeps it.
 *
 *  browser — the print dialog (works everywhere; set the printer as default
 *            and start Chrome with --kiosk-printing to skip the dialog)
 *  bridge  — the free Kovais Print Bridge on this PC: raw ESC/POS to a USB or
 *            network printer, auto-cut and cash drawer, no dialog
 *  rawbt   — Android tablet/phone with the RawBT app (Bluetooth/USB/Wi-Fi)
 *  none    — this device never prints (e.g. the owner's phone)
 */
export type PrintMethod = 'browser' | 'bridge' | 'rawbt' | 'none';

export type BridgeTarget =
  | { type: 'network'; host: string; port: number }
  | { type: 'system'; name: string };

export interface PrinterSettings {
  method: PrintMethod;
  paper: PaperWidth;
  useRollLength: boolean;   // use the driver's roll form, with content at the leading edge
  printLogo: boolean;       // opt in for direct printers that support raster graphics
  tearFeed: number;         // extra ESC/POS lines after the last printed line
  columns: number;          // characters per line for ESC/POS (32 / 42 / 48)
  autoCut: boolean;         // printer has an automatic cutter
  autoPrint: boolean;       // print as soon as a bill is completed
  copies: number;           // receipts per bill (1–3)
  markDuplicates: boolean;  // reprints say DUPLICATE
  openDrawer: boolean;      // open the cash drawer when cash is taken
  bridgeUrl: string;
  bridgeToken: string;
  target: BridgeTarget;
}

const KEY = 'kb_printer_settings_v1';

function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
}

export function defaultPrinterSettings(): PrinterSettings {
  return {
    method: isAndroid() ? 'rawbt' : 'browser',
    paper: 58,
    useRollLength: typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent),
    printLogo: false,
    tearFeed: 2,
    columns: DEFAULT_COLUMNS[58],
    autoCut: false,
    autoPrint: true,
    copies: 1,
    markDuplicates: true,
    openDrawer: false,
    bridgeUrl: 'http://127.0.0.1:9123',
    bridgeToken: '',
    target: { type: 'system', name: '' },
  };
}

@Injectable({ providedIn: 'root' })
export class PrinterSettingsService {

  private subject = new BehaviorSubject<PrinterSettings>(this.load());
  readonly settings$ = this.subject.asObservable();

  get value(): PrinterSettings {
    return this.subject.value;
  }

  save(next: PrinterSettings): void {
    const clean = this.normalize(next);
    this.subject.next(clean);
    if (typeof localStorage !== 'undefined') {
      try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch { /* storage full or blocked */ }
    }
  }

  reset(): void {
    this.save(defaultPrinterSettings());
  }

  private load(): PrinterSettings {
    if (typeof localStorage === 'undefined') return defaultPrinterSettings();
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? this.normalize({ ...defaultPrinterSettings(), ...JSON.parse(raw) }) : defaultPrinterSettings();
    } catch {
      return defaultPrinterSettings();
    }
  }

  private normalize(s: PrinterSettings): PrinterSettings {
    const d = defaultPrinterSettings();
    const method: PrintMethod = ['browser', 'bridge', 'rawbt', 'none'].includes(s.method) ? s.method : d.method;
    const paper: PaperWidth = Number(s.paper) === 80 ? 80 : 58;
    const columns = Math.round(Number(s.columns));
    let target: BridgeTarget = d.target;
    if (s.target && s.target.type === 'network') {
      const port = Math.round(Number(s.target.port));
      target = { type: 'network', host: String(s.target.host || '').trim(), port: port > 0 && port < 65536 ? port : 9100 };
    } else if (s.target && s.target.type === 'system') {
      target = { type: 'system', name: String(s.target.name || '').trim() };
    }
    return {
      method,
      paper,
      useRollLength: typeof s.useRollLength === 'boolean' ? s.useRollLength : d.useRollLength,
      printLogo: s.printLogo === true,
      tearFeed: Number.isInteger(s.tearFeed) && s.tearFeed >= 0 && s.tearFeed <= 5 ? s.tearFeed : d.tearFeed,
      columns: columns >= 24 && columns <= 64 ? columns : DEFAULT_COLUMNS[paper],
      autoCut: !!s.autoCut,
      autoPrint: s.autoPrint !== false,
      copies: Math.min(3, Math.max(1, Math.round(Number(s.copies)) || 1)),
      markDuplicates: s.markDuplicates !== false,
      openDrawer: !!s.openDrawer,
      bridgeUrl: String(s.bridgeUrl || d.bridgeUrl).trim().replace(/\/+$/, ''),
      bridgeToken: String(s.bridgeToken || '').trim(),
      target,
    };
  }
}
