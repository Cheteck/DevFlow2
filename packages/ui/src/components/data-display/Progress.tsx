import type { HTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import type { ComponentTone } from '../../types.js';

export interface ProgressProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  label: string;
  value?: number;
  max?: number;
  indeterminate?: boolean;
  tone?: ComponentTone;
}

export function Progress({
  label,
  value = 0,
  max = 100,
  indeterminate = false,
  tone = 'primary',
  className,
  ...rest
}: ProgressProps) {
  const bounded = Math.min(Math.max(value, 0), max);
  return (
    <div
      {...rest}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={indeterminate ? undefined : bounded}
      className={cx(
        'ui-progress',
        `ui-progress--${tone}`,
        { 'ui-progress--indeterminate': indeterminate },
        className,
      )}
    >
      <div
        className="ui-progress__bar"
        data-indeterminate={indeterminate || undefined}
        style={indeterminate || max <= 0 ? undefined : { width: `${(bounded / max) * 100}%` }}
      />
    </div>
  );
}
