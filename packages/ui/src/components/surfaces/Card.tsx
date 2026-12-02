import { createElement, type HTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';

export type CardElement = 'div' | 'section' | 'article';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: CardElement;
  elevation?: 0 | 1 | 2 | 3;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export function Card({
  as = 'div',
  elevation = 1,
  padding = 'md',
  className,
  ...rest
}: CardProps) {
  return createElement(as, {
    ...rest,
    className: cx(
      'ui-card',
      `ui-card--elevation-${elevation}`,
      `ui-card--padding-${padding}`,
      className,
    ),
  });
}
