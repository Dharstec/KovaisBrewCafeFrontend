import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import {
  Bill, BillLine, BillListPage, CheckoutRequest, OrderType, PaymentFields, PaymentMode, BillStatus
} from '../models/bill.model';

export interface HoldRequest {
  customer_name: string;
  items: BillLine[];
  order_type: OrderType;
  local_id?: string;
  bill_date?: string | null;
}

export interface CompletedQuery {
  start_date?: string;
  end_date?: string;
  status?: BillStatus | 'ALL';
  payment_mode?: PaymentMode | '';
  order_type?: OrderType | '';
  search?: string;
  page?: number;
  limit?: number;
}

@Injectable({ providedIn: 'root' })
export class BillApi {

  private http = inject(HttpClient);
  private base = environment.apiUrl;

  /** Hold a new bill (pending). */
  hold(payload: HoldRequest) {
    return this.http.post<{ bill_id: number; token_no: number | null; grand_total: number; replayed: boolean; bill: Bill }>(
      `${this.base}/bills`, payload);
  }

  /** Update a held bill's items, customer and order type. */
  updateHold(id: number, payload: Omit<HoldRequest, 'local_id' | 'bill_date'>) {
    return this.http.put<{ bill_id: number; grand_total: number; coupon_discount: number }>(
      `${this.base}/bills/${id}`, payload);
  }

  /** Save and complete in one step. Retrying with the same local_id never bills twice. */
  checkout(payload: CheckoutRequest) {
    return this.http.post<{ success: boolean; replayed: boolean; bill: Bill }>(
      `${this.base}/bills/checkout`, payload);
  }

  pending() {
    return this.http.get<Bill[]>(`${this.base}/pending`);
  }

  completed(q: CompletedQuery = {}) {
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(q)) {
      if (v !== undefined && v !== null && v !== '') params[k] = String(v);
    }
    return this.http.get<BillListPage>(`${this.base}/completed`, { params });
  }

  /** One bill with its history (who created, completed, printed, voided it). */
  get(id: number) {
    return this.http.get<Bill>(`${this.base}/bills/${id}`);
  }

  /** Cancel a held bill (admin / manager). */
  cancel(id: number, reason: string) {
    return this.http.post<{ message: string; bill_id: number }>(`${this.base}/bill/cancel/${id}`, { reason });
  }

  /** Void a completed bill (admin / manager). The bill stays on record. */
  void(id: number, reason: string) {
    return this.http.post<{ message: string; bill: Bill }>(`${this.base}/bills/${id}/void`, { reason });
  }

  /** Correct a completed bill (admin). */
  editCompleted(id: number, payload: {
    customer_name: string;
    items: BillLine[];
    order_type?: OrderType;
    reason?: string;
  } & Partial<PaymentFields>) {
    return this.http.put<{ message: string; bill_id: number; grand_total: number; bill: Bill }>(
      `${this.base}/bills/completed/${id}`, payload);
  }

  /** Count a printed receipt; later prints are marked DUPLICATE. */
  markPrinted(id: number) {
    return this.http.post<{ bill_id: number; print_count: number; duplicate: boolean }>(
      `${this.base}/bills/${id}/print`, {});
  }
}
