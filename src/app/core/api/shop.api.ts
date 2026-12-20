import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

/** A shop and what prints at the top and bottom of its receipts. */
export interface Shop {
  id: number;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  fssai_no: string | null;
  receipt_title: string | null;
  receipt_footer: string | null;
  receipt_social: string | null;
  is_active: boolean;
}

export type ShopUpdate = Partial<Pick<Shop,
  'name' | 'address' | 'phone' | 'gstin' | 'fssai_no' | 'receipt_title' | 'receipt_footer' | 'receipt_social'>>;

@Injectable({ providedIn: 'root' })
export class ShopApi {

  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/shops`;

  list() {
    return this.http.get<{ status: string; data: Shop[] }>(this.base);
  }

  /** The shop this device is working in. */
  current() {
    return this.http.get<{ status: string; data: Shop }>(`${this.base}/current`);
  }

  update(id: number, body: ShopUpdate) {
    return this.http.put<{ status: string; data: Shop }>(`${this.base}/${id}`, body);
  }
}
