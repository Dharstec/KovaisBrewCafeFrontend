import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

export interface SalesReport {
  start: string;
  end: string;
  summary: {
    bills: number; items_sold: number; gross: number; discounts: number; net: number; avg_bill: number;
    cash: number; upi: number; card: number; coupon_bills: number;
    void_count: number; void_amount: number; cancelled_count: number;
    expenses: number; net_after_expenses: number;
  };
  by_payment: { payment_mode: string; bills: number; amount: number }[];
  by_order_type: { order_type: string; bills: number; amount: number }[];
  daily: { day: string; bills: number; gross: number; discounts: number; net: number; cash: number; upi: number; card: number }[];
}

export interface ShareRow { qty: number; amount: number; bills: number; share: number; }
export interface ItemRow extends ShareRow { product_id: number | null; name: string; category: string; }
export interface CategoryRow extends ShareRow { category: string; items: number; }
export interface HourRow { hour: number; bills: number; net: number; }
export interface StaffRow {
  user_name: string; bills: number; net: number; discounts: number; cash: number; avg_bill: number;
  voids: number; void_amount: number; cancels: number;
}
export interface VoidRow {
  id: number; token_no: number | null; status: 'VOID' | 'CANCELLED'; customer_name: string | null; order_type: string;
  subtotal: number; grand_total: number; payment_mode: string | null;
  cancel_reason: string | null; cancelled_by_name: string | null; cancelled_at: string | null;
  created_at: string; created_by_name: string | null; completed_by_name: string | null;
}
export interface AuditRow {
  id: number; bill_id: number | null; action: string; reason: string | null; details: any;
  user_name: string | null; created_at: string;
}

@Injectable({ providedIn: 'root' })
export class ReportsApi {

  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/reports`;

  private range(start: string, end: string, extra: Record<string, string | number | null | undefined> = {}) {
    const params: Record<string, string> = { start, end };
    for (const [k, v] of Object.entries(extra)) if (v !== null && v !== undefined && v !== '') params[k] = String(v);
    return { params };
  }

  sales(start: string, end: string) {
    return this.http.get<SalesReport>(`${this.base}/sales`, this.range(start, end));
  }
  items(start: string, end: string, categoryId?: number | null) {
    return this.http.get<{ start: string; end: string; total: number; data: ItemRow[] }>(
      `${this.base}/items`, this.range(start, end, { category_id: categoryId }));
  }
  categories(start: string, end: string) {
    return this.http.get<{ start: string; end: string; total: number; data: CategoryRow[] }>(
      `${this.base}/categories`, this.range(start, end));
  }
  hourly(start: string, end: string) {
    return this.http.get<{ start: string; end: string; data: HourRow[] }>(`${this.base}/hourly`, this.range(start, end));
  }
  staff(start: string, end: string) {
    return this.http.get<{ start: string; end: string; data: StaffRow[] }>(`${this.base}/staff`, this.range(start, end));
  }
  voids(start: string, end: string) {
    return this.http.get<{ start: string; end: string; data: VoidRow[] }>(`${this.base}/voids`, this.range(start, end));
  }
  audit(start: string, end: string, action?: string | null, billId?: number | null) {
    return this.http.get<{ start: string; end: string; data: AuditRow[] }>(
      `${this.base}/audit`, this.range(start, end, { action, bill_id: billId }));
  }
}
