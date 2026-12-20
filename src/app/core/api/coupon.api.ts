import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

export interface CouponPreview {
  code: string;
  discount: number;
  payable: number;
  description: string;
}

@Injectable({ providedIn: 'root' })
export class CouponApi {

  private http = inject(HttpClient);
  private base = environment.apiUrl;

  create(body: any) {
    return this.http.post(`${this.base}/coupons`, body);
  }

  getAll() { return this.http.get<any[]>(`${this.base}/coupons`); }
  update(id: number, b: any) { return this.http.put(`${this.base}/coupons/${id}`, b); }
  delete(id: number) { return this.http.delete(`${this.base}/coupons/${id}`); }

  /** Check a code against a cart total. Nothing is saved or counted. */
  preview(code: string, subtotal: number) {
    return this.http.post<CouponPreview>(`${this.base}/coupons/preview`, { code, subtotal });
  }
}
