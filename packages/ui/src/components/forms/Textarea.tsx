import { forwardRef, useId, type TextareaHTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import { useFormField } from './FormFieldContext.js';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  resize?: 'none' | 'vertical' | 'horizontal' | 'both';
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, hint, error, resize = 'vertical', id, className, ...rest },
  ref,
) {
  const field = useFormField();
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fieldId = id ?? field.id ?? (label ? `ui-textarea-${generated}` : undefined);
  const labelId = fieldId ? `${fieldId}-label` : undefined;
  const hintId = hint ? `${fieldId ?? `ui-textarea-${generated}`}-hint` : undefined;
  const errorId = error ? `${fieldId ?? `ui-textarea-${generated}`}-error` : undefined;
  const describedBy = [field.describedBy, hintId, errorId].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error) || field.invalid;

  return (
    <>
      {label && (
        <label htmlFor={fieldId} id={labelId} className="ui-label">
          {label}
        </label>
      )}
      <textarea
        {...rest}
        ref={ref}
        id={fieldId}
        aria-labelledby={label ? labelId : rest['aria-labelledby']}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cx('ui-textarea', `ui-textarea--resize-${resize}`, className)}
      />
      {hint && (
        <p id={hintId} className="ui-textarea__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="ui-textarea__error" role="alert">
          {error}
        </p>
      )}
    </>
  );
});
