import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../../lib/cx.js';
import type { ComponentTone } from '../../types.js';
import { IconButton } from '../forms/IconButton.js';

export interface AlertProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: ComponentTone;
  title?: string;
  children?: ReactNode;
  dismissible?: boolean;
  dismissLabel?: string;
  onDismiss?: () => void;
}

export function Alert({
  tone = 'info',
  title,
  children,
  dismissible = false,
  dismissLabel = 'Dismiss alert',
  onDismiss,
  className,
  ...rest
}: AlertProps) {
  const urgent = tone === 'danger' || tone === 'warning';
  return (
    <div
      {...rest}
      role={urgent ? 'alert' : 'status'}
      aria-live={urgent ? 'assertive' : 'polite'}
      className={cx('ui-alert', `ui-alert--${tone}`, className)}
    >
      <div className="ui-alert__body">
        {title && <p className="ui-alert__title">{title}</p>}
        {children && <div className="ui-alert__content">{children}</div>}
      </div>
      {dismissible && (
        <IconButton
          label={dismissLabel}
          variant="ghost"
          size="sm"
          className="ui-alert__dismiss"
          onClick={onDismiss}
        >
          ×
        </IconButton>
      )}
    </div>
  );
}
