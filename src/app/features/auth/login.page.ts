import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthLayoutComponent } from './auth-layout.component';
import { AuthApi } from '../../core/api/auth.api';
import { apiErrorMessage } from '../../core/api/api-error';

/* One sign-in step for every role: username (or email) and password. */
@Component({
  standalone: true,
  selector: 'app-login',
  imports: [CommonModule, FormsModule, RouterLink, AuthLayoutComponent],
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss']
})
export class LoginPage implements OnInit {

  authApi = inject(AuthApi);
  router  = inject(Router);

  form = { login: '', password: '' };

  showPassword = false;
  loading      = false;
  error        = '';
  notice       = '';

  constructor() {
    // Back from "Reset password": say so and fill in the username.
    const state = this.router.getCurrentNavigation()?.extras.state as { login?: string; notice?: string } | undefined;
    if (state?.notice) this.notice = state.notice;
    if (state?.login)  this.form.login = state.login;
  }

  ngOnInit() {
    if (this.authApi.isLoggedIn()) {
      this.router.navigateByUrl(this.authApi.isSuperAdmin() ? '/cafes' : '/billing');
    }
  }

  submit() {
    if (this.loading) return;
    const login = this.form.login.trim();
    if (!login || !this.form.password) {
      this.error = 'Enter your username (or email) and password.';
      return;
    }

    this.error   = '';
    this.notice  = '';
    this.loading = true;

    this.authApi.login({ login, password: this.form.password }).subscribe({
      next: (res: any) => {
        this.loading = false;
        if (res?.status === 'success') {
          this.authApi.saveSession(res.data);
          this.router.navigateByUrl(this.authApi.isSuperAdmin() ? '/cafes' : '/billing');
        } else {
          this.error = 'Login failed. Please try again.';
        }
      },
      error: (err) => {
        this.loading       = false;
        this.form.password = '';
        this.error         = apiErrorMessage(err, 'Login failed. Please try again.');
      }
    });
  }
}
