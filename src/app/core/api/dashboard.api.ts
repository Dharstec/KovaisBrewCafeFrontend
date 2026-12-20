import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { DashboardOverview } from '../models/dashboard.model';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class DashboardApi {

  private http = inject(HttpClient);

  /** Everything the dashboard shows for one day (today when no date is given). */
  overview(date?: string) {
    const params: Record<string, string> = {};
    if (date) params['date'] = date;
    return this.http.get<DashboardOverview>(
      `${environment.apiUrl}/dashboard/overview`, { params }
    );
  }

}
