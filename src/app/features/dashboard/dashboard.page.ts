import { Component, DestroyRef, OnInit, PLATFORM_ID, computed, effect, inject } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { BaseChartDirective } from 'ng2-charts';
import { ActiveElement, ChartConfiguration, ChartEvent, TooltipItem } from 'chart.js';

import { DashboardApi } from '../../core/api/dashboard.api';
import { DashboardOverview } from '../../core/models/dashboard.model';
import { ThemeService } from '../../core/services/theme.service';
import { ToastService } from '../../core/services/toast.service';
import { addDays } from '../../core/utils/date';

// Chart.js draws into a canvas, so use the same palette for bars and their HTML keys.
const LIGHT_CHART = {
  accent: '#14694e', hover: '#0e4838', other: '#b8c7c1', otherHover: '#889d94',
  grid: '#e7ece9', axis: '#ced7d2', tick: '#586a61'
};
const DARK_CHART = {
  accent: '#72d7ac', hover: '#a6e4ca', other: '#566e64', otherHover: '#819b90',
  grid: '#30433a', axis: '#40564b', tick: '#b0c3ba'
};
const FONT      = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";

export const PAYMENT_COLORS: Record<string, string> = { UPI: '#6f80c0', CASH: '#219475', CARD: '#d59645' };
const PAYMENT_LABELS: Record<string, string> = { UPI: 'UPI', CASH: 'Cash', CARD: 'Card', SPLIT: 'Split' };
const ORDER_LABELS:   Record<string, string> = { DINE_IN: 'Dine-in', TAKEAWAY: 'Takeaway' };

/** Today's numbers refresh on their own this often (only while the tab is visible). */
const REFRESH_MS = 60_000;

const DOW  = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON  = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** ₹12,340 (Indian grouping); `paise` keeps up to two decimals. */
export function rupees(v: number | null | undefined, paise = false): string {
  const n = Number(v) || 0;
  const a = Math.abs(n);
  return (n < 0 ? '−₹' : '₹') + (paise ? exact.format(a) : whole.format(Math.round(a)));
}

/** Short money for chart axes: ₹950, ₹2.5k, ₹1.2L. */
function axisRupees(v: number): string {
  const one = (n: number) => String(Math.round(n * 10) / 10);
  if (v >= 100000) return `₹${one(v / 100000)}L`;
  if (v >= 1000)   return `₹${one(v / 1000)}k`;
  return `₹${v}`;
}

/** '14:05' → '2:05 pm' */
export function time12(hhmm: string | null | undefined): string {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** 14 → '2 pm' */
function hourLabel(h: number): string {
  return `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
}

/** 14 → '2 – 3 pm', 11 → '11 am – 12 pm' */
function hourRange(h: number): string {
  const next = (h + 1) % 24;
  const a = h < 12 ? 'am' : 'pm', b = next < 12 ? 'am' : 'pm';
  return a === b ? `${h % 12 || 12} – ${next % 12 || 12} ${b}` : `${hourLabel(h)} – ${hourLabel(next)}`;
}

function ymd(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d, dow: new Date(y, m - 1, d).getDay() };
}
/** 'Sat 19 Dec' */
export function dayShort(date: string): string {
  const p = ymd(date);
  return `${DOW[p.dow]} ${p.d} ${MON[p.m - 1]}`;
}
/** 'Saturday, 19 Dec 2026' */
function dayLong(date: string): string {
  const p = ymd(date);
  return `${DOWL[p.dow]}, ${p.d} ${MON[p.m - 1]} ${p.y}`;
}

const plural = (n: number, one: string, many = one + 's') => `${whole.format(n)} ${n === 1 ? one : many}`;

export interface Change {
  dir:   'up' | 'down' | 'same';
  text:  string;   // '12%'
  title: string;   // '12% more than yesterday by this time'
}

/** Percent change, or null when there is nothing to compare with. */
export function change(cur: number, prev: number, against: string): Change | null {
  if (!prev) return null;
  const pct = (cur - prev) / prev * 100;
  const abs = Math.abs(pct);
  if (abs < 0.5) return { dir: 'same', text: 'Same', title: `About the same as ${against}` };
  const text = `${abs >= 10 ? Math.round(abs) : Math.round(abs * 10) / 10}%`;
  return { dir: pct > 0 ? 'up' : 'down', text, title: `${text} ${pct > 0 ? 'more' : 'less'} than ${against}` };
}

interface Kpi {
  key:     string;
  label:   string;
  value:   string;
  compare: string;
  change:  Change | null;
}

interface Alert {
  kind:   'danger' | 'warn' | 'info';
  icon:   'calendar' | 'clock' | 'slash' | 'void';
  text:   string;
  detail: string;
  link:   string;
  action: string;
}

interface HourRow {
  hour:      number;
  label:     string;          // '2 pm'
  range:     string;          // '2 – 3 pm'
  bills:     number | null;   // null: later today, not happened yet
  value:     number | null;   // money for managers, bills for the counter
  prevBills: number;
  prevValue: number;
}

interface DayRow {
  day:      string;
  label:    string;           // 'Sat 19 Dec'
  bills:    number;
  value:    number;
  selected: boolean;
}

@Component({
  standalone: true,
  selector: 'app-dashboard',
  imports: [CommonModule, RouterLink, BaseChartDirective],
  templateUrl: './dashboard.page.html',
  styleUrls: ['./dashboard.page.scss']
})
export class DashboardPage implements OnInit {

  private api        = inject(DashboardApi);
  private toast      = inject(ToastService);
  private destroyRef = inject(DestroyRef);
  private platformId = inject(PLATFORM_ID);

  private readonly theme = inject(ThemeService);
  readonly palette = computed(() => this.theme.dark() ? DARK_CHART : LIGHT_CHART);

  readonly rupees        = rupees;
  readonly time12        = time12;
  readonly dayShort      = dayShort;
  readonly paymentColors = PAYMENT_COLORS;
  readonly paymentLabels = PAYMENT_LABELS;
  readonly orderLabels   = ORDER_LABELS;

  /** The day asked for; null follows the shop's today (and refreshes itself). */
  date: string | null = null;
  data: DashboardOverview | null = null;
  loading = false;
  error = '';
  /** A background refresh failed: the numbers on screen are from `data.as_of`. */
  stale = false;

  hoursView: 'chart' | 'table' = 'chart';
  weekView:  'chart' | 'table' = 'chart';

  /* Built from `data` once per load, so the template does no maths. */
  heading = '';
  kpis: Kpi[] = [];
  alerts: Alert[] = [];

  hourRows: HourRow[] = [];
  hasHourData = false;
  peak: HourRow | null = null;
  curLabel  = 'Today';
  prevLabel = 'Yesterday';
  hoursChart:   ChartConfiguration['data']    = { labels: [], datasets: [] };
  hoursOptions: ChartConfiguration['options'] = {};

  weekRows: DayRow[] = [];
  weekRange = '';
  weekValue = '';
  weekSub = '';
  weekChange: Change | null = null;
  weekChart:   ChartConfiguration['data']    = { labels: [], datasets: [] };
  weekOptions: ChartConfiguration['options'] = {};

  pay: { key: string; label: string; amount: number; share: number; color: string }[] = [];
  payTotal = 0;
  payAria = '';
  orderRows: { label: string; bills: number; amount: number | null; share: number }[] = [];

  maxQty = 1;
  spendMore = 0;

  private sub?: Subscription;

  constructor() {
    effect(() => {
      const colors = this.palette();
      if (this.data) {
        // Redraw the charts on an appearance change without reloading sales.
        this.buildHours(this.data, colors);
        this.buildWeek(this.data, colors);
      }
    });
  }

  ngOnInit() {
    this.load();
    if (!isPlatformBrowser(this.platformId)) return;

    const timer = setInterval(() => this.autoRefresh(), REFRESH_MS);
    const onVisible = () => { if (!document.hidden) this.autoRefresh(); };
    document.addEventListener('visibilitychange', onVisible);
    this.destroyRef.onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      this.sub?.unsubscribe();
    });
  }

  /* ── Choosing the day ─────────────────────────────────────────── */

  get today(): string { return this.data?.today || ''; }
  get yesterday(): string { return this.today ? addDays(this.today, -1) : ''; }
  get onToday(): boolean { return this.date === null; }
  get onYesterday(): boolean { return !!this.date && this.date === this.yesterday; }

  showToday()     { this.setDate(null); }
  showYesterday() { if (this.yesterday) this.setDate(this.yesterday); }

  /** The date box: a future or cleared date puts the shown day back. */
  onDateInput(input: HTMLInputElement) {
    const value = input.value;
    if (!value || (this.today && value > this.today)) {
      if (value) this.toast.warn('That day has not happened yet');
      input.value = this.data?.date || '';
      return;
    }
    this.pickDay(value);
  }

  pickDay(value: string) {
    this.setDate(value === this.today ? null : value);
  }

  private setDate(date: string | null) {
    if (date === this.date) return;
    this.date = date;
    this.load();
  }

  refresh() { this.load(); }

  /** Clicking a day in the 7-day chart opens that day. */
  onWeekClick(e: { active?: object[] }) {
    const el = e.active?.[0] as ActiveElement | undefined;
    const row = el ? this.weekRows[el.index] : undefined;
    if (row) this.pickDay(row.day);
  }

  /* ── Loading ─────────────────────────────────────────────────── */

  private autoRefresh() {
    if (this.date !== null || this.loading || document.hidden) return;
    this.load(true);
  }

  /** Quiet loads (the minute refresh) keep the page as it is and say nothing on failure. */
  private load(quiet = false) {
    this.sub?.unsubscribe();
    if (!quiet) this.loading = true;
    this.sub = this.api.overview(this.date || undefined).subscribe({
      next: d => {
        this.loading = false;
        this.error = '';
        this.stale = false;
        this.apply(d);
      },
      error: err => {
        this.loading = false;
        if (quiet && this.data) { this.stale = true; return; }
        if (err?.status === 400 && this.date !== null) {
          // A day the server will not show (future, or not a date): back to today.
          this.toast.warn(err?.error?.message || 'That day cannot be shown.');
          this.date = null;
          this.load();
          return;
        }
        this.error = err?.status === 0
          ? 'Cannot reach the server. Check the internet connection and try again.'
          : (err?.error?.message || 'The dashboard could not be loaded.');
        if (this.data) this.toast.error(this.error);
      }
    });
  }

  private apply(d: DashboardOverview) {
    this.data = d;
    // The server's today can move on at midnight: stay on "today" then.
    if (this.date !== null && this.date === d.today) this.date = null;

    this.heading = dayLong(d.date);
    this.kpis   = this.buildKpis(d);
    this.alerts = this.buildAlerts(d);
    this.buildHours(d);
    this.buildWeek(d);
    this.buildMoney(d);
    this.maxQty = Math.max(1, ...d.top_items.map(i => i.qty));
    this.spendMore = d.expenses ? Math.max(0, d.expenses.rows.length - 5) : 0;
  }

  /* ── Builders ────────────────────────────────────────────────── */

  private buildKpis(d: DashboardOverview): Kpi[] {
    const s = d.sales, p = d.previous;
    const against = d.is_today ? 'yesterday by this time' : dayShort(d.compare_date);
    const by = d.is_today ? `Yesterday by ${time12(d.as_of)}` : dayShort(d.compare_date);
    const count = (n: number) => whole.format(n);
    const make = (key: string, label: string, cur: number, prev: number, fmt: (n: number) => string): Kpi =>
      ({ key, label, value: fmt(cur), compare: `${by}: ${fmt(prev)}`, change: change(cur, prev, against) });

    if (!d.money) {
      return [
        make('bills',    'Bills',          s.bills,          p.bills,          count),
        make('items',    'Items sold',     s.items,          p.items,          count),
        make('dine',     'Dine-in bills',  s.dine_in_bills,  p.dine_in_bills,  count),
        make('takeaway', 'Takeaway bills', s.takeaway_bills, p.takeaway_bills, count),
      ];
    }
    const avg = make('avg', 'Average bill', n(s.avg_bill), n(p.avg_bill), v => rupees(v));
    if (!s.bills) { avg.value = '—'; avg.change = null; }   // no bills, no average
    if (!p.bills) avg.compare = `${by}: —`;
    return [
      make('net',   'Net sales',  n(s.net), n(p.net), v => rupees(v)),
      make('bills', 'Bills',      s.bills,  p.bills,  count),
      avg,
      make('items', 'Items sold', s.items,  p.items,  count),
    ];
  }

  private buildAlerts(d: DashboardOverview): Alert[] {
    const a = d.alerts, out: Alert[] = [];
    if (a.unclosed_day) {
      out.push({ kind: 'danger', icon: 'calendar', text: `${dayShort(a.unclosed_day)} is not closed`,
                 detail: 'cash not counted', link: '/day-close', action: 'Close it' });
    }
    if (a.pending_bills) {
      out.push({ kind: 'warn', icon: 'clock', text: `${plural(a.pending_bills, 'bill')} on hold`,
                 detail: a.oldest_pending ? `oldest from ${time12(a.oldest_pending)}` : '', link: '/pending', action: 'Open' });
    }
    if (a.sold_out) {
      const more = a.sold_out - a.sold_out_names.length;
      out.push({ kind: 'warn', icon: 'slash', text: `${plural(a.sold_out, 'item')} sold out`,
                 detail: a.sold_out_names.join(', ') + (more > 0 ? ` +${more} more` : ''), link: '/products', action: 'Menu' });
    }
    if (d.money && d.sales.voids) {
      out.push({ kind: 'info', icon: 'void', text: `${plural(d.sales.voids, 'bill')} voided`,
                 detail: rupees(d.sales.void_amount), link: '/reports', action: 'Reports' });
    }
    return out;
  }

  private buildHours(d: DashboardOverview, colors = this.palette()) {
    const money = d.money;
    const now = d.is_today && d.as_of ? Number(d.as_of.slice(0, 2)) : null;

    // Show the hours the shop was busy (either day), at least 8 of them.
    const used = d.hourly.filter(h => h.bills || h.prev_bills).map(h => h.hour);
    let lo = used.length ? Math.min(...used) : 8;
    let hi = used.length ? Math.max(...used) : 21;
    if (now !== null) { lo = Math.min(lo, now); hi = Math.max(hi, now); }
    while (hi - lo < 7) {
      if (lo > 0) lo--;
      if (hi - lo < 7 && hi < 23) hi++;
    }

    const rows: HourRow[] = d.hourly.slice(lo, hi + 1).map(h => {
      const later = now !== null && h.hour > now;
      return {
        hour: h.hour, label: hourLabel(h.hour), range: hourRange(h.hour),
        bills: later ? null : h.bills,
        value: later ? null : (money ? n(h.net) : h.bills),
        prevBills: h.prev_bills,
        prevValue: money ? n(h.prev_net) : h.prev_bills,
      };
    });
    this.hourRows = rows;
    this.hasHourData = rows.some(r => r.value || r.prevValue);
    this.peak = rows.reduce<HourRow | null>((best, r) => (r.value || 0) > (best?.value || 0) ? r : best, null);

    this.curLabel  = d.is_today ? 'Today' : dayShort(d.date);
    this.prevLabel = d.is_today ? 'Yesterday' : dayShort(d.compare_date);
    const fmt = (v: number) => money ? rupees(v) : plural(v, 'bill');

    const bar = { borderRadius: 4, borderSkipped: 'start', maxBarThickness: 18, categoryPercentage: 0.78, barPercentage: 0.9 };
    this.hoursChart = {
      labels: rows.map(r => r.label),
      datasets: [
        { type: 'bar', label: this.prevLabel, data: rows.map(r => r.prevValue),
          backgroundColor: colors.other, hoverBackgroundColor: colors.otherHover, ...bar },
        { type: 'bar', label: this.curLabel, data: rows.map(r => r.value),
          backgroundColor: colors.accent, hoverBackgroundColor: colors.hover, ...bar },
      ] as any,
    };
    this.hoursOptions = this.chartOptions(money, {
      title: items => rows[items[0]?.dataIndex ?? 0]?.range ?? '',
      label: item => {
        const r = rows[item.dataIndex];
        if (item.datasetIndex === 1) {
          return `${this.curLabel}: ${fmt(r.value ?? 0)}${money ? ` · ${plural(r.bills ?? 0, 'bill')}` : ''}`;
        }
        return `${this.prevLabel}: ${fmt(r.prevValue)}${money ? ` · ${plural(r.prevBills, 'bill')}` : ''}`;
      },
    });
  }

  private buildWeek(d: DashboardOverview, colors = this.palette()) {
    const money = d.money, w = d.week;
    const rows: DayRow[] = w.days.map(x => ({
      day: x.day, label: dayShort(x.day), bills: x.bills,
      value: money ? n(x.net) : x.bills, selected: x.day === d.date,
    }));
    this.weekRows = rows;
    this.weekRange = rows.length ? `${dayShort(rows[0].day)} – ${dayShort(rows[rows.length - 1].day)}` : '';

    const against = d.is_today ? 'the 7 days before, by this time' : 'the 7 days before';
    if (money) {
      this.weekValue  = rupees(w.total);
      this.weekSub    = plural(w.bills, 'bill');
      this.weekChange = change(n(w.total), n(w.previous_total), against);
    } else {
      this.weekValue  = plural(w.bills, 'bill');
      this.weekSub    = '';
      this.weekChange = change(w.bills, w.previous_bills, against);
    }

    this.weekChart = {
      labels: rows.map(r => { const p = ymd(r.day); return [DOW[p.dow], String(p.d)]; }),
      datasets: [{
        type: 'bar', label: money ? 'Sales' : 'Bills', data: rows.map(r => r.value),
        backgroundColor: rows.map(r => r.selected ? colors.accent : colors.other),
        hoverBackgroundColor: rows.map(r => r.selected ? colors.hover : colors.otherHover),
        borderRadius: 4, borderSkipped: 'start', maxBarThickness: 24,
        categoryPercentage: 0.72, barPercentage: 0.9,
      }] as any,
    };
    this.weekOptions = {
      ...this.chartOptions(money, {
        title: items => rows[items[0]?.dataIndex ?? 0]?.label ?? '',
        label: item => {
          const r = rows[item.dataIndex];
          return money ? `${rupees(r.value)} · ${plural(r.bills, 'bill')}` : plural(r.bills, 'bill');
        },
      }),
      // Pointer over a day: it can be clicked to open it.
      onHover: (e: ChartEvent, active: ActiveElement[]) => {
        const target = e.native?.target as HTMLElement | undefined;
        if (target) target.style.cursor = active.length ? 'pointer' : 'default';
      },
    };
  }

  private buildMoney(d: DashboardOverview) {
    const s = d.sales;
    const upi = n(s.upi), cash = n(s.cash), card = n(s.card);
    this.payTotal = upi + cash + card;
    const share = (v: number) => this.payTotal ? v / this.payTotal * 100 : 0;
    // UPI, cash, card: this order keeps every neighbour pair easy to tell apart.
    this.pay = [
      { key: 'UPI',  label: 'UPI',  amount: upi,  share: share(upi),  color: PAYMENT_COLORS['UPI'] },
      { key: 'CASH', label: 'Cash', amount: cash, share: share(cash), color: PAYMENT_COLORS['CASH'] },
      { key: 'CARD', label: 'Card', amount: card, share: share(card), color: PAYMENT_COLORS['CARD'] },
    ];
    this.payAria = 'Paid by ' + this.pay.map(p => `${p.label} ${rupees(p.amount)} (${this.pct(p.share)})`).join(', ');

    const total = d.money ? n(s.net) : s.bills;
    const part = (bills: number, amount: number | undefined) =>
      total ? (d.money ? n(amount) : bills) / total * 100 : 0;
    this.orderRows = [
      { label: 'Dine-in',  bills: s.dine_in_bills,  amount: d.money ? n(s.dine_in_amount)  : null, share: part(s.dine_in_bills,  s.dine_in_amount) },
      { label: 'Takeaway', bills: s.takeaway_bills, amount: d.money ? n(s.takeaway_amount) : null, share: part(s.takeaway_bills, s.takeaway_amount) },
    ];
  }

  /** Thin bars, hairline grid, no animation; tooltips say exactly what a bar is. */
  private chartOptions(money: boolean, cb: {
    title: (items: TooltipItem<any>[]) => string;
    label: (item: TooltipItem<any>) => string;
  }): ChartConfiguration['options'] {
    const font = { family: FONT, size: 11 };
    const colors = this.palette();
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      layout: { padding: { top: 4 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#102d24',
          titleColor: '#fff',
          bodyColor: '#ecf3ef',
          titleFont: { family: FONT, size: 12, weight: 'bold' },
          bodyFont: { family: FONT, size: 12 },
          padding: 10,
          cornerRadius: 8,
          boxPadding: 4,
          // The day shown first; hours later today have no bar yet, so no line.
          itemSort: (a: TooltipItem<any>, b: TooltipItem<any>) => b.datasetIndex - a.datasetIndex,
          filter: (item: TooltipItem<any>) => item.raw !== null && item.raw !== undefined,
          callbacks: { title: cb.title, label: cb.label },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: colors.axis },
          ticks: { color: colors.tick, font, maxRotation: 0, autoSkipPadding: 6 },
        },
        y: {
          beginAtZero: true,
          grid: { color: colors.grid },
          border: { display: false },
          ticks: {
            color: colors.tick, font, maxTicksLimit: 5, precision: 0, padding: 6,
            callback: v => money ? axisRupees(Number(v)) : String(v),
          },
        },
      },
    } as ChartConfiguration['options'];
  }

  /* ── Template helpers ────────────────────────────────────────── */

  arrow(c: Change): string { return c.dir === 'up' ? '↗' : c.dir === 'down' ? '↘' : '−'; }
  billLabel(b: { customer_name: string | null; order_type: string }): string {
    return b.customer_name || ORDER_LABELS[b.order_type] || 'Bill';
  }
  pct(v: number): string { return `${Math.round(v)}%`; }
  trackBill(_: number, b: { id: number }) { return b.id; }
  trackName(_: number, x: { name: string }) { return x.name; }
}

/** Numbers that only managers get arrive as undefined for the counter. */
function n(v: number | null | undefined): number { return Number(v) || 0; }
