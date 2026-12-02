import type { HTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';

export type ContainerSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

export interface ContainerProps extends HTMLAttributes<HTMLElement> {
  size?: ContainerSize;
}

export function Container({ size = 'lg', className, ...rest }: ContainerProps) {
  return <main {...rest} className={cx('ui-container', `ui-container--${size}`, className)} />;
}
