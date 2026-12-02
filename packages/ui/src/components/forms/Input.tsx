import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import type { ComponentSize } from '../../types.js';
import { useFormField } from './FormFieldContext.js';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  hint?: string;
  error?: string;
  inputSize?: ComponentSize;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, inputSize = 'md', id, className, ...rest },
  ref,
) {
  const field = useFormField();
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const inputId = id ?? field.id ?? (label ? `ui-input-${generated}` : undefined);
  const hintId = hint ? `${inputId ?? `ui-input-${generated}`}-hint` : undefined;
  const errorId = error ? `${inputId ?? `ui-input-${generated}`}-error` : undefined;
  const describedBy = [field.describedBy, hintId, errorId].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error) || field.invalid;

  return (
    <>
      {label && (
        <label htmlFor={inputId} id={inputId ? `${inputId}-label` : undefined} className="ui-label">
          {label}
        </label>
      )}
      <input
        {...rest}
        ref={ref}
        id={inputId}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cx('ui-input', `ui-input--${inputSize}`, className)}
      />
      {hint && (
        <p id={hintId} className="ui-input__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="ui-input__error" role="alert">
          {error}
        </p>
      )}
    </>
  );
});
