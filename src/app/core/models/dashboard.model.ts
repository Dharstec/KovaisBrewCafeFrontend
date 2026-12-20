/*
 * GET /api/dashboard/overview — everything the dashboard shows for one day.
 * Fields marked "managers" are only sent to admins and managers; cashiers
 * get counts (bills, items, busy hours) and no money.
 */

export interface OverviewTotals {
  bills:          number;
  items:          number;
  takeaway_bills: number;
  dine_in_bills:  number;

  // managers
  net?:             number;
  avg_bill?:        number;
  gross?:           number;
  discounts?:       number;
  cash?:            number;
  upi?:             number;
  card?:            number;
  takeaway_amount?: number;
  dine_in_amount?:  number;
  voids?:           number;
  void_amount?:     number;
}

export interface OverviewHour {
  hour:       number;
  bills:      number;
  prev_bills: number;
  net?:       number;   // managers
  prev_net?:  number;   // managers
}

export interface OverviewItem {
  name:    string;
  qty:     number;
  amount?: number;      // managers
}

export interface OverviewDay {
  day:   string;        // YYYY-MM-DD
  bills: number;
  net?:  number;        // managers
}

export interface OverviewBill {
  id:            number;
  token_no:      number | null;
  time:          string;          // HH:MM
  order_type:    string;
  payment_mode:  string;
  grand_total?:  number;          // managers
  customer_name: string | null;
  staff:         string | null;
  items:         number;
}

export interface OverviewExpense {
  id:           number;
  reason:       string;
  amount:       number;
  payment_mode: string;
  time:         string | null;    // HH:MM
}

export interface DashboardOverview {
  date:         string;           // the day shown
  today:        string;           // the shop's today
  is_today:     boolean;
  as_of:        string | null;    // HH:MM, today only
  compare_date: string;           // the day before
  money:        boolean;

  sales:     OverviewTotals;
  /** The day before; for today only up to the same time of day. */
  previous:  OverviewTotals;
  hourly:    OverviewHour[];      // 24 rows
  top_items: OverviewItem[];
  week: {
    days:            OverviewDay[];   // the 7 days ending on `date`
    bills:           number;
    previous_bills:  number;
    total?:          number;          // managers
    previous_total?: number;          // managers
  };
  recent_bills: OverviewBill[];
  expenses?: {                        // managers
    total: number;
    cash:  number;
    count: number;
    rows:  OverviewExpense[];
  };
  alerts: {
    pending_bills:  number;
    oldest_pending: string | null;    // HH:MM
    sold_out:       number;
    sold_out_names: string[];
    unclosed_day:   string | null;    // YYYY-MM-DD
  };
}
