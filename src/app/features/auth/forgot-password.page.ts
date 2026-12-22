import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthLayoutComponent } from './auth-layout.component';
import { AuthApi } from '../../core/api/auth.api';
import { apiErrorCode, apiErrorMessage } from '../../core/api/api-error';

/* "Forgot password?": e-mails a one-time link to choose a new password. */
@Component({
  standalone: true,
  selector: 'app-forgot-password',
  imports: [CommonModule, FormsModule, RouterLink, AuthLayoutComponent],
  templateUrl: './forgot-password.page.html',
  styleUrls: ['./login.page.scss']
})
export class ForgotPasswordPage {
  private authApi = inject(AuthApi);

  login    = '';
  loading  = false;
  sent     = '';      // the server's answer once the request went through
  error    = '';
  emailOff = false;   // reset by e-mail is not set up on the server

  submit() {
    if (this.loading) return;
    const login = this.login.trim();
    if (!login) {
      this.error = 'Enter your username or email.';
      return;
    }
    this.error    = '';
    this.emailOff = false;
    this.loading  = true;

    this.authApi.forgotPassword(login).subscribe({
      next: res => {
        this.loading = false;
        this.sent = res?.message || 'If that account has an email address, a reset link is on its way.';
      },
      error: err => {
        this.loading  = false;
        this.emailOff = apiErrorCode(err) === 'EMAIL_RESET_OFF';
        this.error    = apiErrorMessage(err, 'Could not send the reset link. Please try again.');
      }
    });
  }

  again() {
    this.sent = '';
  }
}
