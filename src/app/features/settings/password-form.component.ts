import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthApi, sessionContext } from '../../core/api/auth.api';
import { apiErrorMessage } from '../../core/api/api-error';
import { ToastService } from '../../core/services/toast.service';

@Component({
  standalone: true,
  selector: 'app-password-form',
  imports: [CommonModule, FormsModule],
  templateUrl: './password-form.component.html',
  styles: [`
    :host { display: block; max-width: 520px; overflow-wrap: anywhere; }
    .account { display: flex; flex-direction: column; gap: 12px; }
    .account > p { margin-bottom: 0; }
    .form-foot { display: flex; justify-content: flex-end; margin-top: 14px; }
    @media (max-width: 480px) { .form-foot .btn { width: 100%; } }
  `]
})
export class PasswordFormComponent {
  private auth = inject(AuthApi);
  private toast = inject(ToastService);
  readonly user = this.auth.getUser();
  readonly isSuperAdmin = this.auth.isSuperAdmin();

  currentPassword = '';
  newPassword = '';
  confirmPassword = '';
  showPasswords = false;
  passwordSaving = false;
  passwordError = '';

  get passwordProblem(): string {
    if (!this.newPassword) return '';
    if (this.newPassword.length < 8) return 'At least 8 characters.';
    if (this.newPassword.length > 72) return 'At most 72 characters.';
    if (this.newPassword === this.currentPassword) return 'Choose a password different from the current one.';
    if (this.confirmPassword && this.confirmPassword !== this.newPassword) return 'The two new passwords do not match.';
    return '';
  }

  get canChangePassword(): boolean {
    return !!this.currentPassword && this.newPassword.length >= 8 && this.newPassword === this.confirmPassword
      && !this.passwordProblem && !this.passwordSaving;
  }

  changePassword() {
    if (!this.canChangePassword) return;
    this.passwordSaving = true;
    this.passwordError = '';
    const session = sessionContext();
    this.auth.changePassword(this.currentPassword, this.newPassword).subscribe({
      next: res => {
        this.passwordSaving = false;
        if (!this.auth.isCurrentSession(session)) return;
        if (res.accessToken) this.auth.updateToken(res.accessToken);
        this.currentPassword = this.newPassword = this.confirmPassword = '';
        this.toast.success('Password changed', 'Your other devices have been signed out.');
      },
      error: err => {
        this.passwordSaving = false;
        this.passwordError = apiErrorMessage(err, 'Could not change the password.');
      }
    });
  }
}
