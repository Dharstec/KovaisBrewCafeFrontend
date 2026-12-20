import { Component, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CouponApi } from '../../core/api/coupon.api';
import { apiErrorMessage } from '../../core/api/api-error';

const CODE_RX = /^[A-Za-z0-9_-]{3,30}$/;

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule],
  selector: 'app-coupon-form-modal',
  templateUrl: './coupon-form.modal.html',
  styleUrls: ['./coupon-form.modal.scss']
})
export class CouponFormModal implements OnInit {

  api = inject(CouponApi);

  @Input() coupon: any;
  @Output() close = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  form: any = {};
  saving = false;
  error = '';

  ngOnInit() {
    this.form = this.coupon
      ? { ...this.coupon }
      : { is_active: true, discount_type: 'AMOUNT' };
  }

  /** The obvious mistakes, before the server is asked. */
  private problem(): string {
    const f = this.form;
    if (!CODE_RX.test(String(f.code || '').trim())) return 'Code: 3 to 30 letters, digits, - or _ (no spaces).';
    if (!['AMOUNT', 'PERCENT'].includes(f.discount_type)) return 'Choose a discount type.';
    const v = Number(f.discount_value);
    if (!(v > 0)) return 'The discount value must be more than 0.';
    if (f.discount_type === 'PERCENT' && v > 100) return 'A percentage cannot be more than 100.';
    if (f.valid_from && f.valid_to && f.valid_from > f.valid_to) return '"Valid to" must be on or after "valid from".';
    const limit = f.usage_limit;
    if (limit !== null && limit !== undefined && limit !== '' && (!Number.isInteger(Number(limit)) || Number(limit) < 1)) {
      return 'Usage limit must be a whole number above 0, or empty for no limit.';
    }
    return '';
  }

  save() {
    if (this.saving) return;
    const p = this.problem();
    if (p) { this.error = p; return; }

    const f = this.form;
    const body = {
      code: String(f.code).trim().toUpperCase(),
      discount_type: f.discount_type,
      discount_value: Number(f.discount_value),
      min_bill_amount: f.min_bill_amount === '' || f.min_bill_amount === null || f.min_bill_amount === undefined ? 0 : Number(f.min_bill_amount),
      max_discount: f.max_discount === '' || f.max_discount === null || f.max_discount === undefined ? null : Number(f.max_discount),
      valid_from: f.valid_from || null,
      valid_to: f.valid_to || null,
      usage_limit: f.usage_limit === '' || f.usage_limit === null || f.usage_limit === undefined ? null : Number(f.usage_limit),
      is_active: !!f.is_active,
    };

    this.saving = true;
    this.error = '';
    const req = this.coupon ? this.api.update(this.coupon.id, body) : this.api.create(body);
    req.subscribe({
      next: () => { this.saving = false; this.saved.emit(); },
      error: err => {
        this.saving = false;
        this.error = apiErrorMessage(err, 'Could not save the coupon.');
      }
    });
  }
}
