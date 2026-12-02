import { forwardRef, useId, type SelectHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import { useFormField } from './FormFieldContext.js';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  options?: readonly SelectOption[];
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, placeholder, options, id, className, children, ...rest },
  ref,
) {
  const field = useFormField();
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fieldId = id ?? field.id ?? (label ? `ui-select-${generated}` : undefined);
  const hintId = hint ? `${fieldId ?? `ui-select-${generated}`}-hint` : undefined;
  const errorId = error ? `${fieldId ?? `ui-select-${generated}`}-error` : undefined;
  const describedBy = [field.describedBy, hintId, errorId].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error) || field.invalid;

  return (
    <>
      {label && (
        <label htmlFor={fieldId} id={`${fieldId}-label`} className="ui-label">
          {label}
        </label>
      )}
      <select
        {...rest}
        ref={ref}
        id={fieldId}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cx('ui-select', className)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options?.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
        {children}
      </select>
      {hint && (
        <p id={hintId} className="ui-select__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="ui-select__error" role="alert">
          {error}
        </p>
      )}
    </>
  );
});
