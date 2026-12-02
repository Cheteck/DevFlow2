import { forwardRef, useId, type ButtonHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';

export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value'> {
  label: string;
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  {
    label,
    checked = false,
    onCheckedChange,
    onClick,
    disabled,
    className,
    'aria-label': ariaLabel,
    ...rest
  },
  ref,
) {
  const labelId = `ui-switch-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}-label`;

  return (
    <>
      <button
        {...rest}
        ref={ref}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelId}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event);
          if (!disabled && !event.defaultPrevented) onCheckedChange?.(!checked);
        }}
        className={cx('ui-switch', { 'ui-switch--on': checked }, className)}
      >
        <span className="ui-switch__track" aria-hidden="true">
          <span className="ui-switch__thumb" />
        </span>
      </button>
      <span id={labelId} className="ui-label ui-switch__label">
        {label}
      </span>
    </>
  );
});
