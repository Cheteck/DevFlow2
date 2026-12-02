import type { HTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import type { ComponentSize } from '../../types.js';

export interface SpinnerProps extends HTMLAttributes<HTMLSpanElement> {
  label?: string;
  size?: ComponentSize;
  decorative?: boolean;
}

export function Spinner({
  label = 'Loading',
  size = 'md',
  decorative = false,
  className,
  ...rest
}: SpinnerProps) {
  return (
    <span
      {...rest}
      role={decorative ? undefined : 'status'}
      aria-live={decorative ? undefined : 'polite'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative || undefined}
      className={cx('ui-spinner', `ui-spinner--${size}`, className)}
    />
  );
}
