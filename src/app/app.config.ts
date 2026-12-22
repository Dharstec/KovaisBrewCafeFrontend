import { ApplicationConfig, inject, isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { desktop } from './core/desktop';
import { provideRouter, Router } from '@angular/router';
import {
    provideHttpClient,
    withInterceptors,
    HttpErrorResponse, HttpInterceptorFn,
} from '@angular/common/http';
import { routes } from './app.routes';
import { catchError, tap, throwError } from 'rxjs';
import { provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { environment } from '../environments/environment';
import { AuthApi, sessionContext } from './core/api/auth.api';

const sessionChanged = () => new Error('The signed-in account or shop changed. Reload this page.');

export const sessionInterceptor: HttpInterceptorFn = (req, next) => {
    // Only our own API gets the session headers.
    if (!req.url.startsWith(environment.apiUrl + '/')) return next(req);

    const auth = inject(AuthApi);
    const router = inject(Router);
    const session = sessionContext();
    // Storage can change before this tab has received the browser's storage event.
    if (!auth.isCurrentSession(session)) return throwError(sessionChanged);
    const headers: Record<string, string> = {};
    if (session.token) headers['Authorization'] = `Bearer ${session.token}`;
    const path = req.url.slice(environment.apiUrl.length);
    const outletRequest = /^\/(shops|users|create|roles)(\/|\?|$)/.test(path);
    if (session.shopId && (!auth.isSuperAdmin() || outletRequest)) headers['X-Shop-Id'] = session.shopId;

    const authReq = Object.keys(headers).length ? req.clone({ setHeaders: headers }) : req;
    return next(authReq).pipe(
        tap(() => {
            if (!auth.isCurrentSession(session)) throw sessionChanged();
        }),
        catchError((error: HttpErrorResponse) => {
            // Never let an old request sign out a later session.
            if (!auth.isCurrentSession(session)) return throwError(sessionChanged);
            if (error.status === 401 && !req.url.endsWith('/login')) {
                auth.logout();
                router.navigate(['/login']);
            } else if (error.status === 403 && error.error?.code === 'SHOP_UNAVAILABLE') {
                if (auth.isSuperAdmin()) {
                    auth.clearOutlet();
                    router.navigate(['/cafes']);
                } else {
                    // An older client may still have the former café-wide selection.
                    auth.logout();
                    router.navigate(['/login']);
                }
            }
            return throwError(() => error);
        })
    );
};

export const appConfig: ApplicationConfig = {
    providers: [
        provideRouter(routes),
        provideServiceWorker('ngsw-worker.js', {
            enabled: !desktop && typeof location !== 'undefined' && location.protocol !== 'kbc:' && !isDevMode(),
            registrationStrategy: 'registerWhenStable:10000'
        }),
        provideHttpClient(withInterceptors([sessionInterceptor])),
        provideCharts(withDefaultRegisterables())
    ],
};
