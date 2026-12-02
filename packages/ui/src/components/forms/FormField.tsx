import { useId, useMemo, type ReactNode } from 'react';
import { cx } from '../../lib/cx.js';
import { FormFieldContext } from './FormFieldContext.js';

export interface FormFieldProps {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

export function FormField({
  id,
  label,
  hint,
  error,
  required = false,
  className,
  children,
}: FormFieldProps) {
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fieldId = id ?? `ui-field-${generated}`;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const contextValue = useMemo(
    () => ({ id: fieldId, describedBy, invalid: Boolean(error) }),
    [fieldId, describedBy, error],
  );

  return (
    <FormFieldContext.Provider value={contextValue}>
      <div className={cx('ui-form-field', className)}>
        <label htmlFor={fieldId} id={`${fieldId}-label`} className="ui-label">
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </label>
        {children}
        {hint && (
          <p id={hintId} className="ui-form-field__hint">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} className="ui-form-field__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </FormFieldContext.Provider>
  );
}
