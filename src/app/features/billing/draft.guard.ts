import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { AuthApi } from '../../core/api/auth.api';
import { ToastService } from '../../core/services/toast.service';
import { BillingStore } from '../../core/state/billing.store';

/** The cart lives in memory across pages, including while the till is in Pending. */
@Injectable({ providedIn: 'root' })
export class DraftGuard {
  private readonly store = inject(BillingStore);
  private readonly auth = inject(AuthApi);
  private readonly toast = inject(ToastService);
  writing: 'hold' | 'checkout' | null = null;

  constructor() {
    const view = inject(DOCUMENT).defaultView;
    if (!view) return;

    // Only attach a close / reload warning while there is a draft.
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    this.store.cart$.pipe(
      map(items => items.length > 0),
      distinctUntilChanged(),
      takeUntilDestroyed()
    ).subscribe(active => {
      if (active) view.addEventListener('beforeunload', warn);
      else view.removeEventListener('beforeunload', warn);
    });
    inject(DestroyRef).onDestroy(() => view.removeEventListener('beforeunload', warn));

    // An expired session can redirect from any page. Never show this customer's
    // order to the next person who signs in at the counter.
    inject(Router).events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart && !this.auth.isLoggedIn()) this.store.clear();
    });
  }

  private readyToLeave(): boolean {
    if (!this.writing) return true;
    this.toast.warn('Saving this order', 'Wait for confirmation before leaving billing.');
    return false;
  }

  leaveBilling(hasCheckoutDetails: boolean): boolean {
    if (!this.auth.isLoggedIn()) return true;
    if (!this.readyToLeave()) return false;
    return !this.store.getItems().length || !hasCheckoutDetails ||
      confirm('Leave billing? Your items will stay in the cart. Payment details, coupons and the selected date will reset.');
  }

  /** Ask before changing the session or shop, so cancelling cannot mix up tills. */
  discardFor(action: 'switch shops' | 'sign out'): boolean {
    if (!this.readyToLeave()) return false;
    if (this.store.getItems().length &&
        !confirm(`Discard the current order and ${action}? To save it first, cancel and choose Hold in Billing.`)) {
      return false;
    }
    this.store.clear();
    return true;
  }
}
