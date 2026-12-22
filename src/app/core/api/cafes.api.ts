import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

export interface Outlet { id: number; name: string; code: string; is_active: boolean; }
export interface Cafe {
  id: number;
  name: string;
  plan: string;
  expires_on: string | null;
  is_active: boolean;
  expired: boolean;
  days_left: number | null;
  admin_id: number | null;
  admin_name: string | null;
  admin_email: string | null;
  shops: Outlet[];
  user_count: number;
  bill_count: number;
  sales: number;
  last_sale_at: string | null;
}

export interface OutletDetails { name: string; phone: string; address: string; }
export interface NewCafe extends OutletDetails {
  admin_name: string;
  admin_email: string;
  password: string;
  plan: string;
  expires_on: string | null;
}
type Result<T> = { data: T };
type CafeUpdate = Partial<Pick<Cafe, 'name' | 'plan' | 'expires_on' | 'is_active'>>;

@Injectable({ providedIn: 'root' })
export class CafesApi {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/platform/cafes`;

  list() {
    return this.http.get<Result<Cafe[]>>(this.base);
  }

  create(data: NewCafe) {
    return this.http.post<Result<{ id: number; shop_id: number; admin_id: number }>>(this.base, data);
  }

  update(id: number, data: CafeUpdate) {
    return this.http.patch<Result<CafeUpdate>>(`${this.base}/${id}`, data);
  }

  addOutlet(id: number, data: OutletDetails) {
    return this.http.post<Result<Outlet>>(`${this.base}/${id}/shops`, data);
  }

  setOutletAccess(cafeId: number, shopId: number, enabled: boolean) {
    return this.http.patch<Result<Outlet>>(`${this.base}/${cafeId}/shops/${shopId}`, { is_active: enabled });
  }
}
