import type { HTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';

export interface TextProps extends HTMLAttributes<HTMLParagraphElement> {
  variant?: 'small' | 'base' | 'large';
  color?: 'on-surface' | 'on-surface-variant' | 'primary' | 'success' | 'warning' | 'error';
  as?: 'p' | 'span' | 'div' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
}

export function Text({
  variant = 'base',
  color = 'on-surface',
  as: Component = 'p',
  className,
  children,
  ...rest
}: TextProps) {
  const variantClass =
    variant === 'small' ? 'ui-text-sm' :
    variant === 'large' ? 'ui-text-lg' : 'ui-text-base';

  const colorClass =
    color === 'on-surface-variant' ? 'ui-text-on-surface-variant' :
    color === 'primary' ? 'ui-text-primary' :
    color === 'success' ? 'ui-text-success' :
    color === 'warning' ? 'ui-text-warning' :
    color === 'error' ? 'ui-text-error' : 'ui-text-on-surface';

  return (
    <Component
      {...rest}
      className={cx(variantClass, colorClass, className)}
    >
      {children}
    </Component>
  );
}