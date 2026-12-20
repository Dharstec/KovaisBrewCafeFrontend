import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Shop, ShopApi } from '../api/shop.api';
import { DEFAULT_RECEIPT_SHOP, ReceiptShop } from './printer.service';

const CACHE_KEY = 'kb_receipt_shop_v1';

/**
 * The receipt header and footer of the shop this device works in.
 * Loaded once from the server and kept in the browser, so a receipt can
 * still print when the network drops.
 */
@Injectable({ providedIn: 'root' })
export class ShopProfileService {

  private api = inject(ShopApi);
  private cached: { shopId: number; receipt: ReceiptShop } | null = this.readCache();
  private inflight: Promise<ReceiptShop> | null = null;
  private fetchedAt = 0;

  /** Receipt details for the current shop. A saved copy answers at once
   *  (and is refreshed in the background every 10 minutes). */
  async receipt(): Promise<ReceiptShop> {
    const shopId = this.currentShopId();
    if (this.cached && this.cached.shopId === shopId) {
      if (Date.now() - this.fetchedAt > 10 * 60_000) void this.refresh();
      return this.cached.receipt;
    }
    return this.refresh();
  }

  /** Fetch again (after the admin edits the receipt settings). */
  refresh(): Promise<ReceiptShop> {
    if (this.inflight) return this.inflight;
    const shopId = this.currentShopId();
    this.inflight = firstValueFrom(this.api.current())
      .then(res => {
        const receipt = toReceiptShop(res.data);
        this.cached = { shopId, receipt };
        this.fetchedAt = Date.now();
        this.writeCache(this.cached);
        return receipt;
      })
      .catch(() => (this.cached && this.cached.shopId === shopId ? this.cached.receipt : DEFAULT_RECEIPT_SHOP))
      .finally(() => { this.inflight = null; });
    return this.inflight;
  }

  /** Use these values straight away (the Settings page just saved them). */
  remember(shop: Shop): void {
    this.cached = { shopId: shop.id, receipt: toReceiptShop(shop) };
    this.fetchedAt = Date.now();
    this.writeCache(this.cached);
  }

  private currentShopId(): number {
    if (typeof localStorage === 'undefined') return 1;
    return Number(localStorage.getItem('shop_id')) || 1;
  }

  private readCache(): { shopId: number; receipt: ReceiptShop } | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && parsed.receipt && Number(parsed.shopId) ? parsed : null;
    } catch {
      return null;
    }
  }

  private writeCache(value: { shopId: number; receipt: ReceiptShop }): void {
    if (typeof localStorage === 'undefined') return;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(value)); } catch { /* ignore */ }
  }
}

export function toReceiptShop(s: Partial<Shop> | null | undefined): ReceiptShop {
  if (!s) return DEFAULT_RECEIPT_SHOP;
  const t = (v: string | null | undefined) => (v || '').trim();
  return {
    name   : t(s.receipt_title) || t(s.name) || DEFAULT_RECEIPT_SHOP.name,
    address: t(s.address),
    phone  : t(s.phone),
    gstin  : t(s.gstin),
    fssai  : t(s.fssai_no),
    social : t(s.receipt_social),
    thanks : t(s.receipt_footer),
  };
}
