export interface DashboardSummary {
  today_sales:    number;
  today_bills:    number;
  avg_bill:       number;
  cash_total:     number;
  upi_total:      number;
  card_total:     number;
  discount_total: number;
  void_count:     number;
  void_total:     number;
  pending_bills:  number;

  products:          number;
  products_sold_out: number;
  categories:        number;
}
