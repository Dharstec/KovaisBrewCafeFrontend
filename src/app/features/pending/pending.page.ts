import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { BillApi }      from '../../core/api/bill.api';
import { BillingStore } from '../../core/state/billing.store';
import { AuthApi }      from '../../core/api/auth.api';
import { ToastService } from '../../core/services/toast.service';
import { apiErrorMessage } from '../../core/api/api-error';
import { Bill, ORDER_TYPE_LABEL } from '../../core/models/bill.model';

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule],
  selector: 'app-pending-page',
  templateUrl: './pending.page.html',
  styleUrls: ['./pending.page.scss']
})
export class PendingPage implements OnInit {

  api    = inject(BillApi);
  store  = inject(BillingStore);
  router = inject(Router);
  auth   = inject(AuthApi);
  toast  = inject(ToastService);

  readonly orderTypeLabel = ORDER_TYPE_LABEL;

  bills: Bill[] = [];
  loading = false;
  canCancel = this.auth.isManagerOrAdmin();

  /* cancel dialog */
  cancelTarget: Bill | null = null;
  cancelReason = '';
  cancelling   = false;
  cancelError  = '';

  ngOnInit() {
    this.loadBills();
  }

  loadBills() {
    this.loading = true;
    this.api.pending().subscribe({
      next: res => { this.bills = res || []; this.loading = false; },
      error: err => { this.loading = false; this.toast.error('Load failed', apiErrorMessage(err)); }
    });
  }

  askCancel(bill: Bill) {
    this.cancelTarget = bill;
    this.cancelReason = '';
    this.cancelError  = '';
  }

  closeCancel() {
    if (this.cancelling) return;
    this.cancelTarget = null;
  }

  confirmCancel() {
    const bill = this.cancelTarget;
    if (!bill || this.cancelling) return;
    const reason = this.cancelReason.trim();
    if (reason.length < 3) { this.cancelError = 'Write why this bill is cancelled (at least 3 characters).'; return; }

    this.cancelling = true;
    this.api.cancel(bill.id, reason).subscribe({
      next: () => {
        this.cancelling = false;
        this.cancelTarget = null;
        if (this.store.getBillId() === bill.id) this.store.clear();
        this.toast.success('Bill cancelled', `Bill #${bill.id} — kept in reports with the reason`);
        this.loadBills();
      },
      error: err => {
        this.cancelling = false;
        this.cancelError = apiErrorMessage(err, 'Failed to cancel bill');
      }
    });
  }

  edit(bill: Bill) {
    if (this.store.getItems().length && this.store.getBillId() === bill.id) {
      // Resume local changes instead of restoring the older saved version.
      this.router.navigate(['/billing']);
      return;
    }
    if (this.store.getItems().length &&
        !confirm('The billing screen has another order in progress. Replace it with this held bill?')) {
      return;
    }
    this.store.load(bill.items, bill.id, bill.customer_name, { orderType: bill.order_type, tokenNo: bill.token_no });
    this.router.navigate(['/billing']);
  }
}
