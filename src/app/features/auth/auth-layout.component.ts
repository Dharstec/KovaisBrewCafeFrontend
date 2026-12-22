import { Component, inject } from '@angular/core';
import { AppInstallService } from '../../core/services/app-install.service';
import { desktop } from '../../core/desktop';
import { ThemeService } from '../../core/services/theme.service';

@Component({
  selector: 'app-auth-layout',
  standalone: true,
  templateUrl: './auth-layout.component.html',
  styleUrls: ['./auth-layout.component.scss']
})
export class AuthLayoutComponent {
  readonly theme = inject(ThemeService);
  readonly install = inject(AppInstallService);
  readonly version = desktop?.version;
  readonly year = new Date().getFullYear();
}
