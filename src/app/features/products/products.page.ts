import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MenuArtPipe } from '../../shared/menu-art.pipe';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { ProductApi, ProductPayload } from '../../core/api/product.api';
import { AuthApi } from '../../core/api/auth.api';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';
import { Category, MenuProduct, ProductAddon } from '../../core/models/product.model';

type MenuTab = 'items' | 'categories';

interface ProductForm {
  id: number | null;
  name: string;
  category_id: number | null;
  price: number | null;
  is_manual_price: boolean;
  is_sellable: boolean;
  is_available: boolean;
  shortcut_key: string;
  image_url: string;
}

const SHORTCUT_RX = /^[a-z0-9]{1,10}$/;

/**
 * Menu: what the counter sells. Items, prices, shortcut codes, add-ons
 * and categories. Stock is not tracked here (it comes back in a later phase).
 */
@Component({
  standalone: true,
  selector: 'app-products',
  imports: [CommonModule, FormsModule, MenuArtPipe],
  templateUrl: './products.page.html',
  styleUrls: ['./products.page.scss']
})
export class ProductsPage implements OnInit, OnDestroy {

  private api   = inject(ProductApi);
  private auth  = inject(AuthApi);
  private toast = inject(ToastService);

  /** Admins, and roles with the "Material" menu switch, may change the menu. */
  readonly canEdit: boolean = this.auth.isAdmin() || (this.auth.getMenu() as Record<string, boolean>)['Material'] === true;

  tab: MenuTab = 'items';

  /* ── Items ── */
  products: MenuProduct[] = [];
  loading = false;
  search = '';
  categoryFilter: number | null = null;
  page = 1;
  readonly limit = 25;
  total = 0;
  totalPages = 1;
  togglingId: number | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  /* ── Categories ── */
  categories: Category[] = [];
  loadingCategories = false;
  newCategory = '';
  savingCategory = false;
  categoryError = '';
  renameId: number | null = null;
  renameValue = '';

  /* ── Add / edit dialog ── */
  form: ProductForm | null = null;
  saving = false;
  formError = '';

  /* ── Add-ons (edit only) ── */
  addons: ProductAddon[] = [];
  addonsLoading = false;
  addonName = '';
  addonPrice: number | null = null;
  addonSaving = false;
  addonError = '';

  /* ── Delete dialog ── */
  deleteTarget: MenuProduct | null = null;
  deleting = false;

  ngOnInit() {
    this.loadCategories();
    this.loadProducts();
  }

  ngOnDestroy() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  setTab(t: MenuTab) {
    this.tab = t;
    if (t === 'categories') this.loadCategories();
  }

  /* ══════════════ ITEMS ══════════════ */
  loadProducts() {
    this.loading = true;
    this.api.getAll(this.search.trim(), this.page, this.limit, this.categoryFilter).subscribe({
      next: res => {
        this.loading    = false;
        this.products   = res.data || [];
        this.total      = res.total || 0;
        this.totalPages = Math.max(1, res.totalPages || 1);
        if (this.page > this.totalPages) { this.page = this.totalPages; this.loadProducts(); }
      },
      error: err => {
        this.loading = false;
        this.toast.error('Could not load the menu', apiErrorMessage(err));
      }
    });
  }

  onSearchInput() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.page = 1; this.loadProducts(); }, 300);
  }

  onCategoryFilter() {
    this.page = 1;
    this.loadProducts();
  }

  prev() { if (this.page > 1) { this.page--; this.loadProducts(); } }
  next() { if (this.page < this.totalPages) { this.page++; this.loadProducts(); } }

  /** Sold out for today / back on sale. Anyone at the counter may do this. */
  toggleAvailability(p: MenuProduct) {
    if (this.togglingId) return;
    this.togglingId = p.id;
    const next = !p.is_available;
    this.api.setAvailability(p.id, next).subscribe({
      next: () => {
        this.togglingId = null;
        p.is_available = next;
        this.toast.success(next ? 'Back on sale' : 'Marked sold out', p.name);
      },
      error: err => {
        this.togglingId = null;
        this.toast.error('Could not change it', apiErrorMessage(err));
      }
    });
  }

  /* ══════════════ ADD / EDIT ══════════════ */
  openCreate() {
    this.form = {
      id: null,
      name: '',
      category_id: this.categoryFilter ?? (this.categories[0]?.id ?? null),
      price: null,
      is_manual_price: false,
      is_sellable: true,
      is_available: true,
      shortcut_key: '',
      image_url: '',
    };
    this.formError = '';
    this.addons = [];
    if (!this.categories.length) this.loadCategories();
  }

  openEdit(p: MenuProduct) {
    this.form = {
      id: p.id,
      name: p.name,
      category_id: p.category_id,
      price: p.is_manual_price && !Number(p.price) ? null : Number(p.price),
      is_manual_price: !!p.is_manual_price,
      is_sellable: p.is_sellable !== false,
      is_available: p.is_available !== false,
      shortcut_key: p.shortcut_key || '',
      image_url: p.image_url || '',
    };
    this.formError = '';
    this.resetAddonForm();
    this.loadAddons(p.id);
  }

  closeForm() {
    if (this.saving) return;
    this.form = null;
    this.addons = [];
  }

  private validate(f: ProductForm): string {
    if (!f.name.trim()) return 'Give the item a name.';
    if (!f.category_id) return 'Choose a category (add one under Categories first).';
    if (!f.is_manual_price) {
      if (f.price === null || f.price === undefined || String(f.price) === '') return 'Enter the price, or tick "Price is typed at the counter".';
      if (Number(f.price) < 0 || !isFinite(Number(f.price))) return 'The price cannot be negative.';
    }
    const key = f.shortcut_key.trim().toLowerCase();
    if (key && !SHORTCUT_RX.test(key)) return 'Shortcut code: up to 10 letters or digits, no spaces.';
    return '';
  }

  save() {
    const f = this.form;
    if (!f || this.saving) return;
    const problem = this.validate(f);
    if (problem) { this.formError = problem; return; }

    const body: ProductPayload = {
      name: f.name.trim(),
      category_id: f.category_id,
      price: f.is_manual_price && (f.price === null || String(f.price) === '') ? null : Number(f.price),
      is_manual_price: f.is_manual_price,
      is_sellable: f.is_sellable,
      is_available: f.is_available,
      shortcut_key: f.shortcut_key.trim().toLowerCase() || null,
      image_url: f.image_url.trim() || null,
    };

    this.saving = true;
    this.formError = '';
    const req: Observable<{ success: boolean; product?: MenuProduct }> =
      f.id ? this.api.productUpdate(f.id, body) : this.api.productCreate(body);
    req.subscribe({
      next: res => {
        this.saving = false;
        const created = !f.id;
        this.toast.success(created ? 'Item added' : 'Item saved', body.name);
        if (created && res?.product?.id) {
          // Stay open so add-ons can be added straight away.
          this.form = { ...f, id: res.product.id };
          this.addons = [];
          this.resetAddonForm();
        } else {
          this.form = null;
        }
        this.loadProducts();
        this.loadCategories();
      },
      error: err => {
        this.saving = false;
        this.formError = apiErrorMessage(err, 'Could not save the item');
      }
    });
  }

  /* ══════════════ ADD-ONS ══════════════ */
  private resetAddonForm() {
    this.addonName = '';
    this.addonPrice = null;
    this.addonError = '';
  }

  loadAddons(productId: number) {
    this.addonsLoading = true;
    this.api.getAddons(productId).subscribe({
      next: res => { this.addons = res || []; this.addonsLoading = false; },
      error: () => { this.addons = []; this.addonsLoading = false; }
    });
  }

  addAddon() {
    const id = this.form?.id;
    if (!id || this.addonSaving) return;
    const name = this.addonName.trim();
    const price = Number(this.addonPrice);
    if (!name) { this.addonError = 'Name the add-on (e.g. Extra shot).'; return; }
    if (this.addonPrice === null || String(this.addonPrice) === '' || !isFinite(price) || price < 0) {
      this.addonError = 'Enter the add-on price (0 or more).';
      return;
    }
    this.addonSaving = true;
    this.addonError = '';
    this.api.createAddon(id, { name, price }).subscribe({
      next: a => {
        this.addonSaving = false;
        this.addons = [...this.addons, a];
        this.resetAddonForm();
        this.bumpAddonCount(id, 1);
      },
      error: err => {
        this.addonSaving = false;
        this.addonError = apiErrorMessage(err, 'Could not add it');
      }
    });
  }

  removeAddon(a: ProductAddon) {
    const id = this.form?.id;
    if (!id) return;
    this.api.deleteAddon(a.id).subscribe({
      next: () => {
        this.addons = this.addons.filter(x => x.id !== a.id);
        this.bumpAddonCount(id, -1);
      },
      error: err => this.toast.error('Could not remove the add-on', apiErrorMessage(err))
    });
  }

  private bumpAddonCount(productId: number, delta: number) {
    const p = this.products.find(x => x.id === productId);
    if (p) p.addon_count = Math.max(0, (Number(p.addon_count) || 0) + delta);
  }

  /* ══════════════ DELETE ══════════════ */
  askDelete(p: MenuProduct) { this.deleteTarget = p; }
  closeDelete() { if (!this.deleting) this.deleteTarget = null; }

  confirmDelete() {
    const p = this.deleteTarget;
    if (!p || this.deleting) return;
    this.deleting = true;
    this.api.productDelete(p.id).subscribe({
      next: () => {
        this.deleting = false;
        this.deleteTarget = null;
        this.toast.success('Item removed from the menu', p.name);
        this.loadProducts();
        this.loadCategories();
      },
      error: err => {
        this.deleting = false;
        this.toast.error('Could not remove it', apiErrorMessage(err));
      }
    });
  }

  /* ══════════════ CATEGORIES ══════════════ */
  loadCategories() {
    this.loadingCategories = true;
    this.api.getAllCategories().subscribe({
      next: res => { this.categories = res?.data || []; this.loadingCategories = false; },
      error: err => {
        this.loadingCategories = false;
        this.toast.error('Could not load categories', apiErrorMessage(err));
      }
    });
  }

  addCategory() {
    const name = this.newCategory.trim();
    if (!name || this.savingCategory) return;
    this.savingCategory = true;
    this.categoryError = '';
    this.api.createCategory(name).subscribe({
      next: () => {
        this.savingCategory = false;
        this.newCategory = '';
        this.toast.success('Category added', name);
        this.loadCategories();
      },
      error: err => {
        this.savingCategory = false;
        this.categoryError = apiErrorMessage(err, 'Could not add the category');
      }
    });
  }

  startRename(c: Category) {
    this.renameId = c.id;
    this.renameValue = c.name;
    this.categoryError = '';
  }

  cancelRename() { this.renameId = null; }

  saveRename(c: Category) {
    const name = this.renameValue.trim();
    if (!name || name === c.name) { this.renameId = null; return; }
    this.api.renameCategory(c.id, name).subscribe({
      next: () => {
        this.renameId = null;
        c.name = name;
        this.toast.success('Category renamed', name);
        this.loadProducts();
      },
      error: err => { this.categoryError = apiErrorMessage(err, 'Could not rename it'); }
    });
  }

  deleteCategory(c: Category) {
    if (c.product_count) {
      this.categoryError = `“${c.name}” still has ${c.product_count} item(s). Move or remove them first.`;
      return;
    }
    if (typeof window !== 'undefined' && !window.confirm(`Delete the category “${c.name}”?`)) return;
    this.api.deleteCategory(c.id).subscribe({
      next: () => {
        this.toast.success('Category deleted', c.name);
        if (this.categoryFilter === c.id) this.categoryFilter = null;
        this.loadCategories();
      },
      error: err => { this.categoryError = apiErrorMessage(err, 'Could not delete it'); }
    });
  }

  /* ── helpers ── */
  priceLabel(p: MenuProduct): string {
    if (p.is_manual_price && !Number(p.price)) return 'Typed at counter';
    return '₹' + Number(p.price).toFixed(2).replace(/\.00$/, '');
  }

  trackById(_: number, x: { id: number }) { return x.id; }
}
