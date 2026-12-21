import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { BillingProduct } from '../../core/models/product.model';

@Component({
  standalone: true,
  selector: 'app-billing-shortcuts',
  imports: [CommonModule],
  templateUrl: './billing-shortcuts.html',
  styleUrl: './billing-shortcuts.scss',
})
export class BillingShortcuts {
  @Input({ required: true }) shortcutProducts: BillingProduct[] = [];
  @Output() close = new EventEmitter<void>();
}
