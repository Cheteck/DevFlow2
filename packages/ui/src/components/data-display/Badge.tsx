import type { HTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import type { ComponentTone } from '../../types.js';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: ComponentTone;
  dot?: boolean;
  label?: string;
}

export function Badge({ tone = 'neutral', dot = false, label, className, ...rest }: BadgeProps) {
  return (
    <span
      {...rest}
      aria-label={label ?? rest['aria-label']}
      className={cx('ui-badge', `ui-badge--${tone}`, { 'ui-badge--dot': dot }, className)}
    />
  );
}
