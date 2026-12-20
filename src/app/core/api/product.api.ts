import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { BillingProduct, Category, MenuProduct, ProductAddon } from '../models/product.model';

export interface ProductPayload {
  name: string;
  category_id: number | null;
  price: number | null;
  image_url?: string | null;
  is_sellable?: boolean;
  is_manual_price?: boolean;
  is_available?: boolean;
  shortcut_key?: string | null;
}

@Injectable({ providedIn: 'root' })
export class ProductApi {

  private http = inject(HttpClient);
  private base = environment.apiUrl;

  /* ── Billing screen ── */
  getAllBilling() {
    return this.http.get<BillingProduct[]>(`${this.base}/products_billing`);
  }

  getAllCategoriesBilling() {
    return this.http.get<{ success: boolean; data: Category[] }>(`${this.base}/category_billing`);
  }

  /** Sold out today / back on sale. Any signed-in user may do this. */
  setAvailability(id: number, isAvailable: boolean) {
    return this.http.patch<{ success: boolean; product: { id: number; name: string; is_available: boolean } }>(
      `${this.base}/products/${id}/availability`, { is_available: isAvailable });
  }

  /* ── Menu management ── */
  getAll(search = '', page = 1, limit = 20, categoryId: number | string | null = null) {
    const params: Record<string, string> = { search, page: String(page), limit: String(limit) };
    if (categoryId) params['category_id'] = String(categoryId);
    return this.http.get<{ data: MenuProduct[]; page: number; limit: number; total: number; totalPages: number }>(
      `${this.base}/products`, { params });
  }

  productCreate(body: ProductPayload) {
    return this.http.post<{ success: boolean; product: MenuProduct }>(`${this.base}/products`, body);
  }

  productUpdate(id: number, body: Partial<ProductPayload> & { is_active?: boolean }) {
    return this.http.put<{ success: boolean; message: string }>(`${this.base}/products/${id}`, body);
  }

  productDelete(id: number) {
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/products/${id}`);
  }

  /* ── Categories ── */
  getAllCategories() {
    return this.http.get<{ success: boolean; data: Category[] }>(`${this.base}/category`);
  }

  createCategory(name: string) {
    return this.http.post<{ success: boolean; data: Category }>(`${this.base}/category`, { name });
  }

  renameCategory(id: number, name: string) {
    return this.http.put<{ success: boolean; data: Category }>(`${this.base}/category/${id}`, { name });
  }

  deleteCategory(id: number) {
    return this.http.delete<{ success: boolean; message: string }>(`${this.base}/category/${id}`);
  }

  /* ── Add-ons ── */
  getAddons(productId: number) {
    return this.http.get<ProductAddon[]>(`${this.base}/products/${productId}/addons`);
  }

  createAddon(productId: number, payload: { name: string; price: number }) {
    return this.http.post<ProductAddon>(`${this.base}/products/${productId}/addons`, payload);
  }

  deleteAddon(addonId: number) {
    return this.http.delete<any>(`${this.base}/products/addons/${addonId}`);
  }
}
