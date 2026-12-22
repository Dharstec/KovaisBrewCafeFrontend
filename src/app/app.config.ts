import { ApplicationConfig, inject, isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { desktop } from './core/desktop';
import { provideRouter, Router } from '@angular/router';
import {
    provideHttpClient,
    withInterceptors,
    HttpErrorResponse,
} from '@angular/common/http';
import { routes } from './app.routes';
import { catchError, throwError } from 'rxjs';
import { provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { environment } from '../environments/environment';
import { clearSession } from './core/api/auth.api';

export const appConfig: ApplicationConfig = {
    providers: [
        provideRouter(routes),
        provideServiceWorker('ngsw-worker.js', {
            enabled: !desktop && typeof location !== 'undefined' && location.protocol !== 'kbc:' && !isDevMode(),
            registrationStrategy: 'registerWhenStable:10000'
        }),
        provideHttpClient(withInterceptors([
            (req, next) => {
                // Only our own API gets the session headers.
                if (!req.url.startsWith(environment.apiUrl)) return next(req);

                const router = inject(Router);
                let token: string | null = null;
                let shopId: string | null = null;
                if (typeof window !== 'undefined') {
                    token = localStorage.getItem('token');
                    shopId = localStorage.getItem('shop_id');
                }
                const headers: Record<string, string> = {};
                if (token) headers['Authorization'] = `Bearer ${token}`;
                if (shopId) headers['X-Shop-Id'] = shopId;

                const authReq = Object.keys(headers).length
                    ? req.clone({ setHeaders: headers })
                    : req;
                return next(authReq).pipe(catchError((error: HttpErrorResponse) => {
                    // A wrong password on the sign-in form is also a 401: that
                    // one is shown on the form instead of ending a session.
                    const isLogin = req.url.endsWith('/login');
                    if (error.status === 401 && !isLogin) {
                        if (typeof window !== 'undefined') clearSession();
                        router.navigate(['/login']);
                    }
                    return throwError(() => error);
                }));
            },
        ])),
        provideCharts(withDefaultRegisterables())
    ],
};
