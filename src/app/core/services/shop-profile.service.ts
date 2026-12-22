import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthApi, sessionContext } from '../api/auth.api';
import { Shop, ShopApi } from '../api/shop.api';
import { DEFAULT_RECEIPT_SHOP, ReceiptShop } from './printer.service';

const CACHE_KEY = 'kb_receipt_shop_v1';
type Session = ReturnType<typeof sessionContext>;
interface ReceiptCache {
  cafeId: number | null;
  cafeName: string;
  shopId: number;
  fetchedAt: number;
  receipt: ReceiptShop;
}

/**
 * The receipt header and footer of the shop this device works in.
 * Loaded once from the server and kept in the browser, so a receipt can
 * still print when the network drops.
 */
@Injectable({ providedIn: 'root' })
export class ShopProfileService {

  private api = inject(ShopApi);
  private auth = inject(AuthApi);
  private inflight: { session: Session; result: Promise<ReceiptShop> } | null = null;

  private identity() {
    const user = this.auth.getUser();
    return {
      cafeId: Number(user?.cafe_id) || null,
      cafeName: String(user?.cafe_name || '').trim(),
      shopId: this.auth.getCurrentShopId(),
    };
  }

  /** Receipt details for the current shop. A saved copy answers at once
   *  (and is refreshed in the background every 10 minutes). */
  async receipt(): Promise<ReceiptShop> {
    if (!this.auth.isLoggedIn() || !this.auth.isCurrentSession()) return DEFAULT_RECEIPT_SHOP;
    // Read through storage so signing out or changing a profile in another tab
    // immediately invalidates this tab's copy too.
    const cached = this.readCache();
    if (cached) {
      if (Date.now() - cached.fetchedAt > 10 * 60_000) void this.refresh().catch(() => {});
      return cached.receipt;
    }
    return this.refresh();
  }

  /** Fetch again (after the admin edits the receipt settings). */
  refresh(): Promise<ReceiptShop> {
    const session = sessionContext();
    if (!session.token || !this.auth.isCurrentSession(session)) return Promise.resolve(DEFAULT_RECEIPT_SHOP);
    if (this.inflight && this.auth.isCurrentSession(this.inflight.session)) return this.inflight.result;
    const identity = this.identity();
    const result = firstValueFrom(this.api.current())
      .then(res => res.data, () => null)
      .then(shop => {
        if (!this.auth.isCurrentSession(session)) throw new Error('The account or shop changed.');
        // The settings page may have saved a newer profile while this read was pending.
        if (!shop || this.inflight?.session !== session || !this.matches(shop)) {
          return this.readCache()?.receipt ?? toReceiptShop(null, identity.cafeName);
        }
        const receipt = toReceiptShop(shop, identity.cafeName);
        this.writeCache({ ...identity, fetchedAt: Date.now(), receipt });
        return receipt;
      })
      .finally(() => {
        if (this.inflight?.session === session) this.inflight = null;
      });
    this.inflight = { session, result };
    return result;
  }

  /** Use these values straight away (the Settings page just saved them). */
  remember(shop: Shop): void {
    if (!this.auth.isLoggedIn() || !this.auth.isCurrentSession() || !this.matches(shop)) return;
    this.inflight = null;
    const identity = this.identity();
    this.writeCache({ ...identity, fetchedAt: Date.now(), receipt: toReceiptShop(shop, identity.cafeName) });
  }

  private matches(shop: Shop & { cafe_id?: number | null }): boolean {
    const { cafeId, shopId } = this.identity();
    return shopId > 0 && Number(shop.id) === shopId &&
      (shop.cafe_id == null || cafeId === null || Number(shop.cafe_id) === cafeId);
  }

  private readCache(): ReceiptCache | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      const cached: ReceiptCache | null = raw ? JSON.parse(raw) : null;
      const { shopId, cafeId, cafeName } = this.identity();
      // A legacy entry with only a shop ID cannot establish the café it belongs to.
      return cached?.receipt && shopId > 0 && cached.shopId === shopId &&
        cached.cafeId === cafeId && cached.cafeName === cafeName ? cached : null;
    } catch {
      return null;
    }
  }

  private writeCache(value: ReceiptCache): void {
    if (typeof localStorage === 'undefined') return;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(value)); } catch { /* ignore */ }
  }
}

export function toReceiptShop(s: Partial<Shop> | null | undefined, cafeName = ''): ReceiptShop {
  if (!s) return { ...DEFAULT_RECEIPT_SHOP, name: cafeName.trim() || DEFAULT_RECEIPT_SHOP.name };
  const t = (v: string | null | undefined) => (v || '').trim();
  return {
    name   : t(s.receipt_title) || t(s.name) || t(cafeName) || DEFAULT_RECEIPT_SHOP.name,
    address: t(s.address),
    phone  : t(s.phone),
    gstin  : t(s.gstin),
    fssai  : t(s.fssai_no),
    social : t(s.receipt_social),
    thanks : t(s.receipt_footer),
  };
}
