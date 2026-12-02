import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import { useFormField } from './FormFieldContext.js';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  label?: string;
  hint?: string;
  error?: string;
  indeterminate?: boolean;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, hint, error, indeterminate = false, id, className, disabled, ...rest },
  ref,
) {
  const field = useFormField();
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const inputId = id ?? field.id ?? (label ? `ui-checkbox-${generated}` : undefined);
  const hintId = hint ? `${inputId ?? `ui-checkbox-${generated}`}-hint` : undefined;
  const errorId = error ? `${inputId ?? `ui-checkbox-${generated}`}-error` : undefined;
  const describedBy = [field.describedBy, hintId, errorId].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error) || field.invalid;

  return (
    <>
      <label
        htmlFor={inputId}
        className={cx('ui-checkbox', { 'ui-checkbox--disabled': disabled }, className)}
      >
        <input
          {...rest}
          ref={ref}
          id={inputId}
          type="checkbox"
          disabled={disabled}
          aria-checked={indeterminate ? 'mixed' : undefined}
          data-indeterminate={indeterminate || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="ui-checkbox__input"
        />
        <span className="ui-checkbox__label">{label}</span>
      </label>
      {hint && (
        <p id={hintId} className="ui-checkbox__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="ui-checkbox__error" role="alert">
          {error}
        </p>
      )}
    </>
  );
});
