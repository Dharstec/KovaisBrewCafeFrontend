/* A menu item as the billing screen sees it. */
export interface BillingProduct {
  id: number;
  name: string;
  price: number;
  image_url: string | null;
  category_id: number;
  category: string;
  is_manual_price: boolean;
  is_available: boolean;
  shortcut_key: string | null;
  has_addons: boolean;
}

/* A menu item on the Products screen. */
export interface MenuProduct {
  id: number;
  name: string;
  price: number;
  image_url: string | null;
  category_id: number | null;
  category_name: string | null;
  is_sellable: boolean;
  is_manual_price: boolean;
  is_active: boolean;
  is_available: boolean;
  shortcut_key: string | null;
  addon_count: number;
}

export interface Category {
  id: number;
  name: string;
  product_count?: number;
}

export interface ProductAddon {
  id: number;
  name: string;
  price: number | string;
}
