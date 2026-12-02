import type { LabelHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';

export interface LabelProps extends LabelHTMLAttributes<HTMLLabelElement> {
  required?: boolean;
}

export function Label({ required = false, className, children, ...rest }: LabelProps) {
  return (
    <label {...rest} className={cx('ui-label', className)}>
      {children}
      {required && <span aria-hidden="true"> *</span>}
    </label>
  );
}
