import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthApi } from '../../core/api/auth.api';
import { Cafe, CafesApi, NewCafe, Outlet } from '../../core/api/cafes.api';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';
import { BillingStore } from '../../core/state/billing.store';
import { DraftGuard } from '../billing/draft.guard';

type Mode = 'create' | 'manage' | 'outlet' | 'access' | 'outletAccess';
type Filter = 'All cafés' | 'Active' | 'Due in 7 days' | 'Expired' | 'Suspended';
const emptyForm = (): NewCafe => ({
  name: '', admin_name: '', admin_email: '', password: '', phone: '', address: '',
  plan: 'Monthly', expires_on: null
});

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './cafes.page.html',
  styleUrls: ['./cafes.page.scss']
})
export class CafesPage implements OnInit {
  private api = inject(CafesApi);
  private auth = inject(AuthApi);
  private router = inject(Router);
  private guard = inject(DraftGuard);
  private billing = inject(BillingStore);
  private changes = inject(ChangeDetectorRef);
  private toast = inject(ToastService);
  @ViewChild('editor', { static: true }) editor!: ElementRef<HTMLDialogElement>;
  readonly filters: Filter[] = ['All cafés', 'Active', 'Due in 7 days', 'Expired', 'Suspended'];
  readonly money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });
  filter: Filter = 'All cafés';
  query = '';
  cafes: Cafe[] = [];
  selected?: Cafe;
  selectedOutlet?: Outlet;
  expandedId?: number;
  readonly currentShopId = this.auth.getCurrentShopId();
  mode: Mode = 'create';
  form = emptyForm();
  loading = false;
  saving = false;
  error = '';
  formError = '';

  ngOnInit() { this.load(); }

  load() {
    if (this.loading) return;
    this.error = '';
    this.loading = true;
    this.api.list().subscribe({
      next: res => { this.cafes = res.data; this.loading = false; },
      error: err => { this.error = apiErrorMessage(err, 'Could not load cafés.'); this.loading = false; }
    });
  }

  state(c: Cafe) {
    if (!c.is_active) return 'Suspended';
    if (c.expired) return 'Expired';
    return c.days_left != null && c.days_left <= 7 ? 'Due soon' : 'Active';
  }

  matches(c: Cafe, key: Filter) {
    switch (key) {
      case 'All cafés': return true;
      case 'Active': return c.is_active && !c.expired;
      case 'Due in 7 days': return this.state(c) === 'Due soon';
      default: return this.state(c) === key;
    }
  }

  count(key: Filter) { return this.cafes.filter(c => this.matches(c, key)).length; }

  enabledCount(c: Cafe) { return c.shops.filter(shop => shop.is_active).length; }

  get visible() {
    const q = this.query.trim().toLowerCase();
    return this.cafes.filter(c => this.matches(c, this.filter) &&
      (!q || [c.name, c.plan, c.admin_name, c.admin_email, ...c.shops.flatMap(s => [s.name, s.code])]
        .some(value => value?.toLowerCase().includes(q))));
  }

  get dialogTitle() {
    switch (this.mode) {
      case 'create': return 'Add café';
      case 'manage': return 'Manage café';
      case 'outlet': return 'Add outlet';
      default: return this.actionLabel + '?';
    }
  }

  get actionLabel() {
    switch (this.mode) {
      case 'create': return 'Create café';
      case 'manage': return 'Save changes';
      case 'outlet': return 'Create outlet';
      case 'access': return this.selected?.is_active ? 'Suspend café' : 'Restore café';
      case 'outletAccess': return this.selectedOutlet?.is_active ? 'Disable outlet' : 'Enable outlet';
    }
  }

  show(mode: Mode, cafe?: Cafe, shopId?: number) {
    if (this.saving || this.loading) return;
    const outlet = cafe?.shops.find(shop => shop.id === shopId);
    if (mode === 'outletAccess' && !outlet) return;
    this.mode = mode;
    this.selected = cafe;
    this.selectedOutlet = outlet;
    this.form = emptyForm();
    this.formError = '';
    if (cafe && mode === 'manage') {
      const { name, plan, expires_on } = cafe;
      Object.assign(this.form, { name, plan, expires_on });
    }
    const dialog = this.editor.nativeElement;
    // Render the correct title and controls before the browser moves focus.
    this.changes.detectChanges();
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    dialog.querySelector<HTMLElement>('input, .cancel')?.focus();
  }

  close() {
    if (this.saving) return;
    this.form = emptyForm();
    this.editor.nativeElement.close();
  }

  save() {
    if (this.saving) return;
    const c = this.selected;
    const { name, phone, address, plan, expires_on } = this.form;
    let request: Observable<unknown>;
    let message: string;
    if (this.mode === 'create') {
      request = this.api.create({ ...this.form, expires_on: expires_on || null });
      message = 'Café and administrator created';
    } else if (!c) return;
    else if (this.mode === 'manage') {
      request = this.api.update(c.id, { name, plan, expires_on: expires_on || null });
      message = 'Café updated';
    } else if (this.mode === 'access') {
      request = this.api.update(c.id, { is_active: !c.is_active });
      message = c.is_active ? 'Café suspended' : 'Suspension removed';
    } else if (this.mode === 'outletAccess') {
      const shop = this.selectedOutlet;
      if (!shop) return;
      if (shop.is_active && shop.id === this.currentShopId && (this.guard.writing || this.billing.getItems().length)) {
        this.formError = 'Finish or hold the current order in Billing before disabling this outlet.';
        return;
      }
      request = this.api.setOutletAccess(c.id, shop.id, !shop.is_active);
      message = shop.is_active ? 'Outlet disabled' : 'Outlet enabled';
    } else {
      request = this.api.addOutlet(c.id, { name, address, phone });
      message = 'Outlet added';
    }

    this.saving = true;
    this.formError = '';
    request.subscribe({
      next: () => {
        this.saving = false;
        this.close();
        if (this.mode === 'outletAccess' && this.selectedOutlet?.id === this.currentShopId) {
          this.auth.setOutletUnavailable(this.selectedOutlet.is_active);
        }
        if (this.mode === 'outlet' || this.mode === 'outletAccess') {
          this.expandedId = c?.id;
        } else {
          this.query = '';
          this.filter = 'All cafés';
        }
        this.auth.notifyShopsChanged();
        this.toast.success(message);
        this.load();
      },
      error: err => {
        this.saving = false;
        this.formError = apiErrorMessage(err, 'Could not save. Check the details and try again.');
      }
    });
  }

  enter(cafe: Cafe, shopId: number, page: 'billing' | 'users' | 'settings') {
    if (this.saving || this.loading || !this.auth.isCurrentSession() || !this.auth.isSuperAdmin()) return;
    if (!cafe.shops.some(s => s.id === shopId && s.is_active)) return;
    const url = this.router.createUrlTree(['/', page], {
      queryParams: page === 'settings' ? { tab: 'receipt' } : undefined
    });
    if (shopId === this.currentShopId) {
      this.auth.setOutletUnavailable(false);
      this.router.navigateByUrl(url);
      return;
    }
    if (!this.guard.discardFor('switch shops')) return;
    this.auth.setCurrentShopId(shopId, cafe);
    // Start a fresh view and clear any data held in the previous outlet's services.
    window.location.assign(this.router.serializeUrl(url));
  }
}
