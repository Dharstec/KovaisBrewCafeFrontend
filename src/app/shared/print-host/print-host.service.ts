import { Injectable } from '@angular/core';
import { PaperWidth, PrintDoc, ReceiptShop, ReceiptView } from '../../core/services/printer.service';

/** What the print host shows while the browser print dialog is open. */
export type PrintJob =
  | { kind: 'receipt'; view: ReceiptView; shop: ReceiptShop; paper: PaperWidth }
  | { kind: 'test';    label: string;   shop: ReceiptShop; paper: PaperWidth }
  | { kind: 'doc';     doc: PrintDoc;     shop: ReceiptShop; paper: PaperWidth };

export interface PrintHostView {
  render(job: PrintJob | null): void;
}

/** Connects the services that print with the one host in the app shell. */
@Injectable({ providedIn: 'root' })
export class PrintHostService {

  private host: PrintHostView | null = null;
  private busy = false;

  /** Measurement, a bitmap and the print dialog all use the same hidden receipt. */
  async withJob<T>(job: PrintJob, read: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error('A receipt is already being prepared. Wait for it to finish.');
    this.busy = true;
    try {
      this.render(job);
      return await read();
    } finally {
      this.busy = false;
      this.render(null);
    }
  }

  attach(host: PrintHostView): void { this.host = host; }

  detach(host: PrintHostView): void {
    if (this.host === host) this.host = null;
  }

  /** Draw a job (or clear it with null) synchronously, ready to measure. */
  render(job: PrintJob | null): void {
    if (!this.host) {
      if (job) throw new Error('Receipt is not ready to print.');
      return;
    }
    this.host.render(job);
  }
}
