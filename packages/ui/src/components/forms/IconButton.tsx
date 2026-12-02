import { forwardRef, type ReactNode } from 'react';
import { cx } from '../../lib/cx.js';
import { Button, type ButtonProps } from './Button.js';

export interface IconButtonProps extends Omit<ButtonProps, 'children'> {
  /** Nom accessible obligatoire : une icône seule ne nomme pas le bouton. */
  label: string;
  children?: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton({ label, variant = 'ghost', size = 'icon', className, children, ...rest }, ref) {
    return (
      <Button
        {...rest}
        ref={ref}
        variant={variant}
        size={size}
        aria-label={label}
        className={cx('ui-icon-button', className)}
      >
        {children}
      </Button>
    );
  },
);
