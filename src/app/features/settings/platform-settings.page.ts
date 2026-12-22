import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { apiErrorMessage } from '../../core/api/api-error';
import { AuthApi, sessionContext } from '../../core/api/auth.api';
import { Shop, ShopApi, ShopUpdate } from '../../core/api/shop.api';
import { ToastService } from '../../core/services/toast.service';
import { PasswordFormComponent } from './password-form.component';

/** The route chooses the form. Device settings and print services belong to the till. */
@Component({
  standalone: true,
  selector: 'app-platform-settings-page',
  imports: [CommonModule, FormsModule, RouterLink, PasswordFormComponent],
  templateUrl: './platform-settings.page.html',
  styleUrls: ['./platform-settings.page.scss']
})
export class PlatformSettingsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthApi);
  private readonly shopApi = inject(ShopApi);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly tab = this.auth.isSuperAdmin() ? this.route.snapshot.data['platformTab'] : null;
  cafeName = '';
  shop: Shop | null = null;
  shopForm!: Required<ShopUpdate>;
  shopLoading = false;
  shopSaving = false;
  shopError = '';

  constructor() {
    if (this.tab !== 'receipt') return;
    this.route.queryParamMap.pipe(
      map(params => params.get('outlet')),
      distinctUntilChanged(),
      takeUntilDestroyed(),
    ).subscribe(() => this.loadShop());
  }

  // A stale link or a change of outlet in another tab must never edit a different shop.
  private selected(id: number, session?: ReturnType<typeof sessionContext>): boolean {
    return this.tab === 'receipt' && this.auth.isSuperAdmin() && this.auth.isCurrentSession(session) &&
      this.auth.hasOutlet() && this.auth.getCurrentShopId() === id &&
      this.route.snapshot.queryParamMap.get('outlet') === String(id);
  }

  private clearSelection() {
    this.shop = null;
    this.shopError = 'Select the outlet again from Cafés.';
  }

  private setShop(shop: Shop) {
    this.cafeName = this.auth.getUser()?.cafe_name || '';
    this.shop = shop;
    this.shopForm = {
      name: shop.name || '', address: shop.address || '', phone: shop.phone || '', gstin: shop.gstin || '',
      fssai_no: shop.fssai_no || '', receipt_title: shop.receipt_title || '',
      receipt_footer: shop.receipt_footer || '', receipt_social: shop.receipt_social || '',
    };
  }

  loadShop() {
    this.shop = null;
    const session = sessionContext();
    const id = this.auth.getCurrentShopId();
    if (!this.selected(id, session)) return this.clearSelection();
    this.shopLoading = true;
    this.shopError = '';
    this.shopApi.current().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        this.shopLoading = false;
        if (Number(res.data?.id) !== id || !this.selected(id, session)) return this.clearSelection();
        this.setShop(res.data);
      },
      error: err => {
        this.shopLoading = false;
        this.shopError = apiErrorMessage(err, 'Could not load the outlet details.');
      }
    });
  }

  saveShop() {
    if (!this.shop || this.shopSaving) return;
    const id = Number(this.shop.id);
    const session = sessionContext();
    if (!this.selected(id, session)) return this.clearSelection();
    const f = this.shopForm;
    if (!f.name.trim()) { this.shopError = 'The outlet name is required.'; return; }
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
    this.shopApi.update(id, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: res => {
        this.shopSaving = false;
        if (Number(res.data?.id) !== id || !this.selected(id, session)) return this.clearSelection();
        this.setShop(res.data);
        this.toast.success('Outlet details saved', res.data.name);
      },
      error: err => {
        this.shopSaving = false;
        this.shopError = apiErrorMessage(err, 'Could not save the outlet details.');
      }
    });
  }
}
