import { Component, DestroyRef, ElementRef, HostListener, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, startWith, switchMap } from 'rxjs';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthApi } from '../core/api/auth.api';
import { ShopApi } from '../core/api/shop.api';
import { desktop } from '../core/desktop';
import { AppInstallService } from '../core/services/app-install.service';
import { ThemeService } from '../core/services/theme.service';
import { DraftGuard } from '../features/billing/draft.guard';

type Panel = 'more' | 'profile' | 'shop';
type Navigation = 'top' | 'side' | 'compact' | 'auto';
const NAVIGATION_KEY = 'kb_navigation';

/** Wide standalone windows start with labels, smaller ones with icons.
 * A user's explicit choice takes precedence on this device. */
function initialNavigation(): Navigation {
  if (typeof window === 'undefined') return 'top';
  try {
    const saved = localStorage.getItem(NAVIGATION_KEY);
    if (saved === 'top' || saved === 'side' || saved === 'compact') return saved;
  } catch { /* Site storage can be unavailable. */ }
  return desktop || window.matchMedia('(display-mode: standalone)').matches ? 'auto' : 'top';
}

@Component({
  selector: 'app-topbar',
  standalone: true,
  host: {
    '[class.side-layout]': 'sideLayout',
    '[class.compact]': 'compact',
    '[class.offline]': 'offline'
  },
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './topbar.component.html',
  styleUrls: ['./topbar.component.scss']
})
export class TopbarComponent implements OnInit {
  private readonly auth = inject(AuthApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly shopApi = inject(ShopApi);
  private readonly draft = inject(DraftGuard);
  private readonly router = inject(Router);
  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private navigation = initialNavigation();
  private narrowWindow = false;
  readonly install = inject(AppInstallService);
  readonly version = desktop?.version;
  offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  readonly theme = inject(ThemeService);
  readonly appearances = ['light', 'dark', 'system'] as const;
  readonly userName = this.auth.getUser()?.user_name || 'User';
  readonly isAdmin = this.auth.isAdmin();
  readonly isSuperAdmin = this.auth.isSuperAdmin();
  readonly cafeName = this.isSuperAdmin ? 'Kovais Brew POS' : this.auth.getUser()?.cafe_name || 'Kovai’s Brew Café';
  readonly userRole = this.isSuperAdmin ? 'Super Admin' : this.isAdmin ? 'Outlet admin' : this.auth.isManagerOrAdmin() ? 'Manager' : 'Staff';
  private readonly menu = this.auth.getMenu();

  private readonly sales = [
    { url: '/dashboard', label: 'Dashboard', visible: this.menu.Billing, icon: 'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z' },
    { url: '/billing', label: 'Billing', visible: this.menu.Billing, icon: 'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2zM9 9h6m-6 5h4' },
    { url: '/pending', label: 'Pending', visible: this.menu.Billing, icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2' },
    { url: '/completed', label: 'Completed', visible: this.menu.Billing, icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6' }
  ].filter(link => link.visible);
  private readonly catalogue = [
    { url: '/products', label: 'Menu', visible: this.menu.Material, icon: 'M5 19a2 2 0 0 1 2-2h12V3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12M9 8h6M9 12h4M17 17v4' }
  ].filter(link => link.visible);
  private readonly operations = [
    { url: '/expenses', label: 'Daily spend', visible: true, icon: 'M3 5h17v14H3zM20 9h-6v6h6M16.5 12h.01' },
    { url: '/day-close', label: 'Day close', visible: true, icon: 'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M9 15l2 2 4-4' },
    { url: '/reports', label: 'Reports', visible: this.auth.isManagerOrAdmin(), icon: 'M4 4v16h17M9 15v-4m5 4V4m5 11V8' },
  ].filter(link => link.visible);
  private readonly management = [
    { url: '/cafes', label: 'Cafés', visible: this.isSuperAdmin, icon: 'M3 9l2-6h14l2 6M5 12v9h14v-9M9 21v-6h6v6M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 9l1-6m5 6-1-6' },
    { url: '/coupons', label: 'Coupons', visible: this.isAdmin, icon: 'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v2m0 4v2m0 4v2' },
    { url: '/users', label: this.isSuperAdmin ? 'Users & roles' : 'Outlet staff', visible: this.isAdmin, icon: 'M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M5 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0M16 3a4 4 0 0 1 0 8m2 3q4 1 4 6' },
    { url: '/settings', label: 'Settings', visible: true, icon: 'M3 7h9m5 0h4M3 17h4m5 0h9M12 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0' }
  ].filter(link => link.visible);
  readonly main = [...this.management.filter(l => l.url === '/cafes'), ...this.sales, ...this.catalogue];
  readonly more = [...this.operations, ...this.management.filter(l => l.url !== '/cafes')];
  readonly allLinks = [...this.main, ...this.more];
  readonly groups = [
    { label: 'Sales', links: this.sales },
    { label: 'Operations', links: [...this.catalogue, ...this.operations] },
    { label: 'Management', links: this.management }
  ].filter(group => group.links.length);
  readonly currentShopId = this.auth.getCurrentShopId();
  shops: { id: number; name: string; cafe_id?: number; cafe_name?: string }[] = [];
  panel: Panel | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(max-width: 1199px)');
    const update = () => { this.narrowWindow = media.matches; };
    update();
    media.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => media.removeEventListener('change', update));
  }

  get sideLayout(): boolean { return this.navigation !== 'top'; }
  get compact(): boolean {
    return this.navigation === 'compact' || (this.navigation === 'auto' && this.narrowWindow);
  }

  selectNavigation(mode: 'side' | 'top' | 'compact'): void {
    this.navigation = mode;
    try { localStorage.setItem(NAVIGATION_KEY, mode); } catch { /* Apply in this window. */ }
  }

  @HostListener('window:online')
  @HostListener('window:offline')
  checkNetwork(): void { this.offline = !navigator.onLine; }

  get currentShopName(): string {
    if (this.isSuperAdmin && !this.auth.hasOutlet()) return this.shops.length ? 'Choose outlet' : 'No active outlet';
    return this.shops.find(s => s.id === this.currentShopId)?.name || `Shop ${this.currentShopId}`;
  }

  get canSwitchShop(): boolean {
    return this.isSuperAdmin && this.shops.length > 0 && (this.shops.length > 1 || !this.auth.hasOutlet());
  }

  canOpen(url: string): boolean {
    return !this.isSuperAdmin || url === '/cafes' || url === '/settings' || this.auth.hasOutlet();
  }

  get currentSection(): string | undefined {
    const links = this.sideLayout ? this.allLinks : this.more;
    return links.find(link => this.router.isActive(link.url, false))?.label;
  }

  ngOnInit(): void {
    if (this.isSuperAdmin) {
      this.auth.shopsChanged.pipe(
        startWith(undefined),
        switchMap(() => this.auth.getShops().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(this.destroyRef)
      ).subscribe(res => {
        this.shops = res?.data || [];
        this.auth.setOutletUnavailable(!this.shops.some(shop => shop.id === this.currentShopId));
      });
    } else {
      this.shopApi.current().subscribe({
        next: res => { this.shops = [res.data]; },
        error: () => {}
      });
    }
  }

  @HostListener('document:click', ['$event'])
  @HostListener('document:focusin', ['$event'])
  onOutside(event: Event): void {
    if (!this.panel) return;
    const owner = this.element.nativeElement.querySelector(`[data-panel="${this.panel}"]`);
    if (!owner?.contains(event.target as Node)) this.panel = null;
  }

  @HostListener('document:keydown.escape')
  closeMenu(): void {
    if (!this.panel) return;
    this.element.nativeElement.querySelector<HTMLButtonElement>(`[data-panel="${this.panel}"] > button`)?.focus();
    this.panel = null;
  }

  toggle(panel: Panel): void {
    this.panel = this.panel === panel ? null : panel;
  }

  switchShop(shopId: number): void {
    this.panel = null;
    if (!this.isSuperAdmin || shopId === this.currentShopId || !this.auth.isCurrentSession()) return;
    const shop = this.shops.find(s => s.id === shopId);
    if (!shop || !this.draft.discardFor('switch shops')) return;
    this.auth.setCurrentShopId(shopId, shop.cafe_id && shop.cafe_name
      ? { id: shop.cafe_id, name: shop.cafe_name } : undefined);
    window.location.reload();
  }

  logout(): void {
    if (!this.draft.discardFor('sign out')) return;
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
