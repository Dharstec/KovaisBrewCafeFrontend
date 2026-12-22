import { defaultPrinterSettings, PrinterSettings } from './printer-settings.service';
import { DEFAULT_COLUMNS } from './printer.service';

export const WINDOWS_KIT = 'assets/Windows-USB.zip?v=1.0.6';

export interface BridgePrinter { name: string; driver?: string; port?: string; status?: string; }

export function isPos58Usb(printer: BridgePrinter): boolean {
  return /^USB\d+:?$/i.test(printer.port?.trim() || '') &&
    /\b(?:(?:AT[- _]*)?POS[- _]*H?|HOP[- _]*H)58(?:BT)?\b/i.test(printer.name);
}

export function printerFault(queue: BridgePrinter): string {
  if (/Offline|Paused|PaperOut|PaperJam|DoorOpen|Error|NotAvailable|UserIntervention|PendingDeletion|PaperProblem|OutputBinFull|NoToner|OutOfMemory/i.test(queue.status || '')) {
    return queue.name + ' reports ' + queue.status + '. Check the printer and Windows queue, then try again.';
  }
  return '';
}

export function pos58Settings(current: PrinterSettings, matchBrowser: boolean): PrinterSettings {
  const { bridgeUrl } = defaultPrinterSettings();
  return {
    ...current, method: 'bridge', paper: 58, columns: DEFAULT_COLUMNS[58],
    copies: 1, tearFeed: 0, printLogo: false, matchBrowser, autoCut: false, openDrawer: false,
    bridgeUrl, bridgeToken: current.bridgeUrl === bridgeUrl ? current.bridgeToken : '',
    target: { type: 'system', name: '' },
  };
}
