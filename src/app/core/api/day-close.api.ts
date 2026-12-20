import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

export interface DayReport {
  date: string;
  shop: { id: number; name?: string; receipt_title?: string | null };
  bills: number;
  gross: number;
  discounts: number;
  net: number;
  avg_bill: number;
  cash: number;
  upi: number;
  card: number;
  coupon_bills: number;
  void_count: number;
  void_amount: number;
  cancelled_count: number;
  pending_count: number;
  first_bill: number | null;
  last_bill: number | null;
  first_at: string | null;
  last_at: string | null;
  by_order_type: { order_type: string; bills: number; amount: number }[];
  top_items: { name: string; qty: number; amount: number }[];
  expenses: { recorded: number; paid_all_modes: number; cash_paid: number };
}

export interface CashCount {
  opening_cash: number;
  cash_sales: number;
  cash_expenses: number;
  expected_cash: number;
  counted_cash: number | null;
  variance: number | null;
}

export interface DayClosing {
  id: number;
  business_date: string;
  opening_cash: number;
  cash_sales: number;
  cash_expenses: number;
  expected_cash: number;
  counted_cash: number;
  variance: number;
  total_sales: number;
  total_bills: number;
  notes: string | null;
  closed_by_name: string | null;
  closed_at: string;
  updated_at: string | null;
}

export interface DayView {
  date: string;
  report: DayReport;
  cash: CashCount;
  closing: DayClosing | null;
  previous_close: { date: string; counted_cash: number } | null;
  can_close: boolean;
}

@Injectable({ providedIn: 'root' })
export class DayCloseApi {

  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/day-close`;

  get(date?: string) {
    return this.http.get<DayView>(this.base, date ? { params: { date } } : {});
  }

  close(body: { date: string; opening_cash: number; counted_cash: number; notes?: string }) {
    return this.http.post<{ message: string; date: string; report: DayReport; cash: CashCount; closing: DayClosing }>(
      this.base, body);
  }

  history(start?: string, end?: string) {
    const params: Record<string, string> = {};
    if (start) params['start'] = start;
    if (end) params['end'] = end;
    return this.http.get<{ data: DayClosing[] }>(`${this.base}/history`, { params });
  }
}
