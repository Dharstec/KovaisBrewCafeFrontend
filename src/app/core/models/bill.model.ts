/* Shapes the billing API returns. Money fields arrive as numbers. */

export type OrderType   = 'DINE_IN' | 'TAKEAWAY';
export type PaymentMode = 'CASH' | 'UPI' | 'CARD' | 'SPLIT';
export type BillStatus  = 'PENDING' | 'COMPLETED' | 'VOID' | 'CANCELLED';

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  DINE_IN:  'Dine-in',
  TAKEAWAY: 'Takeaway',
};

/** One line of a bill. Add-on lines have no productId. */
export interface BillLine {
  productId: number | null;
  name: string;
  price: number;
  qty: number;
}

export interface BillAuditEntry {
  id: number;
  action: 'CREATED' | 'UPDATED' | 'COMPLETED' | 'EDITED' | 'VOIDED' | 'CANCELLED' | 'PRINTED' | 'REPRINTED' | string;
  reason: string | null;
  details?: any;
  user_name: string | null;
  created_at: string;
}

export interface Bill {
  id: number;
  shop_id: number;
  status: BillStatus;
  token_no: number | null;
  order_type: OrderType;
  customer_name: string | null;
  subtotal: number | null;
  discount_amount: number | null;
  coupon_code: string | null;
  coupon_discount: number | null;
  grand_total: number;
  payment_mode: PaymentMode | null;
  cash_amount: number | null;
  upi_amount: number | null;
  card_amount: number | null;
  cash_tendered: number | null;
  created_at: string;
  created_by_name: string | null;
  completed_at: string | null;
  completed_by_name: string | null;
  cancel_reason: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  print_count: number;
  local_id: string | null;
  items: BillLine[];
  audit?: BillAuditEntry[];
}

export interface BillListSummary {
  cash_total: number;
  upi_total: number;
  card_total: number;
  grand_total: number;
  void_total: number;
  void_count: number;
}

export interface BillListPage {
  data: Bill[];
  total: number;
  page: number;
  totalPages: number;
  summary: BillListSummary;
}

export interface PaymentFields {
  payment_mode: PaymentMode;
  cash_amount?: number | null;
  upi_amount?: number | null;
  card_amount?: number | null;
  cash_tendered?: number | null;
}

export interface CheckoutRequest extends PaymentFields {
  bill_id?: number | null;
  local_id: string;
  items: BillLine[];
  customer_name: string;
  order_type: OrderType;
  coupon_code?: string | null;
  bill_date?: string | null;
}
