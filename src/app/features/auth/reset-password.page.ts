import { Component, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { CommonModule, Location, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthLayoutComponent } from './auth-layout.component';
import { AuthApi } from '../../core/api/auth.api';
import { apiErrorCode, apiErrorMessage } from '../../core/api/api-error';

type Step = 'checking' | 'ready' | 'invalid' | 'done';

const MIN_PASSWORD = 8;   // same rule as the API
const MAX_PASSWORD = 72;

/* Opened from a reset link (/reset-password?token=…), from an email or
   from an admin. Sets a new password; the link then stops working. */
@Component({
  standalone: true,
  selector: 'app-reset-password',
  imports: [CommonModule, FormsModule, RouterLink, AuthLayoutComponent],
  templateUrl: './reset-password.page.html',
  styleUrls: ['./login.page.scss']
})
export class ResetPasswordPage implements OnInit {
  private authApi    = inject(AuthApi);
  private route      = inject(ActivatedRoute);
  private router     = inject(Router);
  private location   = inject(Location);
  private platformId = inject(PLATFORM_ID);

  step: Step = 'checking';
  userName   = '';
  password   = '';
  confirm    = '';
  show       = false;
  loading    = false;
  error      = '';
  linkError  = '';

  private token = '';

  ngOnInit() {
    if (!isPlatformBrowser(this.platformId)) return; // checked in the browser only
    this.token = this.route.snapshot.queryParamMap.get('token') || '';
    // Keep the token out of the address bar and history (tills are shared).
    if (this.token) this.location.replaceState('/reset-password');
    if (!this.token) {
      this.fail('Open the whole link from your reset message, or ask for a new one.');
      return;
    }
    this.authApi.checkResetLink(this.token).subscribe({
      next: res => {
        this.userName = res.data.user_name;
        this.step = 'ready';
      },
      error: err => this.fail(apiErrorMessage(err, 'This reset link cannot be used. Ask for a new one.'))
    });
  }

  get min() { return MIN_PASSWORD; }

  get problem(): string {
    if (this.password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
    if (this.password.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
    if (this.password !== this.confirm) return 'The two passwords do not match.';
    return '';
  }

  submit() {
    if (this.loading) return;
    if (this.problem) {
      this.error = this.problem;
      return;
    }
    this.error   = '';
    this.loading = true;

    this.authApi.resetPassword(this.token, this.password).subscribe({
      next: res => {
        this.loading  = false;
        this.password = this.confirm = '';
        this.token    = '';
        // Signed in on this device as the same person? That session just ended.
        if (this.authApi.getUser()?.user_name === res.data.user_name) this.authApi.logout();
        this.step = 'done';
      },
      error: err => {
        this.loading = false;
        if ((apiErrorCode(err) || '').startsWith('RESET_LINK_')) this.fail(apiErrorMessage(err));
        else this.error = apiErrorMessage(err, 'Could not change the password. Please try again.');
      }
    });
  }

  signIn() {
    this.router.navigate(['/login'], {
      state: { login: this.userName, notice: 'Password changed. Sign in with your new password.' }
    });
  }

  private fail(message: string) {
    this.linkError = message;
    this.step = 'invalid';
  }
}
