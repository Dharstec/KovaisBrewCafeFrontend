import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CUP_PATHS } from '../../core/services/receipt-logo';
import { PrintHostService, PrintHostView, PrintJob } from './print-host.service';

/**
 * The one place a receipt (or the day-close report) is drawn for the
 * browser print dialog. It lives in the app shell, so every page prints
 * the same receipt, and nothing else on the screen ends up on paper.
 */
@Component({
  selector: 'app-print-host',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './print-host.component.html',
  styleUrls: ['./print-host.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrintHostComponent implements OnInit, OnDestroy, PrintHostView {

  private service = inject(PrintHostService);
  private cdr = inject(ChangeDetectorRef);

  job: PrintJob | null = null;
  readonly cupPaths = CUP_PATHS;

  ngOnInit(): void { this.service.attach(this); }
  ngOnDestroy(): void { this.service.detach(this); }

  render(job: PrintJob | null): void {
    this.job = job;
    this.cdr.detectChanges();   // in the DOM now, so it can be measured
  }
}
