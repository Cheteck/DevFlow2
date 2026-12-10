import { forwardRef, useCallback, useEffect, useId, useRef, useState, type HTMLAttributes } from 'react';
import { cx } from '../../lib/cx.js';
import { isEscapeKey } from '../../lib/keyboard.js';

export interface DropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface DropdownProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onSelect'> {
  /** Whether the dropdown is open */
  open?: boolean;
  /** Called when open state changes */
  onOpenChange?: (open: boolean) => void;
  /** Called when an option is selected */
  onSelect?: (option: DropdownOption) => void;
  /** Available options */
  options?: readonly DropdownOption[];
  /** Initially selected option value */
  defaultValue?: string;
  /** Controlled value */
  value?: string;
  /** Label for the trigger button */
  label?: string;
  /** ARIA label for the dropdown */
  'aria-label'?: string;
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export const Dropdown = forwardRef<HTMLDivElement, DropdownProps>(function Dropdown(
  {
    open: controlledOpen,
    onOpenChange,
    onSelect,
    options = [],
    defaultValue,
    value: controlledValue,
    label,
    'aria-label': ariaLabel,
    className,
    ...rest
  },
  ref,
) {
  const [open, setOpen] = useState(controlledOpen ?? false);
  const [selectedValue, setSelectedValue] = useState(defaultValue);
  const effectiveValue = controlledValue ?? selectedValue;
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Open/close on Escape
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEscapeKey({ key: event.key })) {
        setOpen(false);
        onOpenChange?.(false);
        if (buttonRef.current) buttonRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenChange]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (listRef.current && !listRef.current.contains(event.target as Node)) {
        setOpen(false);
        onOpenChange?.(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open, onOpenChange]);

  const handleSelect = useCallback(
    (option: DropdownOption) => {
      // Uncontrolled mode only: in controlled mode the parent owns `value`.
      if (controlledValue === undefined) setSelectedValue(option.value);
      onSelect?.(option);
      setOpen(false);
      onOpenChange?.(false);
      if (buttonRef.current) buttonRef.current.focus();
    },
    [onSelect, onOpenChange, controlledValue],
  );

  // Keyboard navigation within dropdown
  useEffect(() => {
    if (!open || !listRef.current) return;
    const list = listRef.current;
    const focusableItems = Array.from(list.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter(
        (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
      );

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        onOpenChange?.(false);
        if (buttonRef.current) buttonRef.current.focus();
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const firstFocusable = focusableItems[0];
        const lastFocusable = focusableItems[focusableItems.length - 1];
        if (document.activeElement === lastFocusable) {
          firstFocusable?.focus();
        } else {
          const currentIndex = focusableItems.indexOf(document.activeElement as HTMLElement);
          const next = focusableItems[currentIndex + 1];
          (next ?? firstFocusable)?.focus();
        }
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        const firstFocusable = focusableItems[0];
        const lastFocusable = focusableItems[focusableItems.length - 1];
        if (document.activeElement === firstFocusable) {
          lastFocusable?.focus();
        } else {
          const currentIndex = focusableItems.indexOf(document.activeElement as HTMLElement);
          const prev = focusableItems[currentIndex - 1];
          (prev ?? lastFocusable)?.focus();
        }
        return;
      }

      if (event.key === 'Enter') {
        const focused = document.activeElement as HTMLElement | null;
        const optionEl = focused?.closest('[data-dropdown-option]');
        if (optionEl instanceof HTMLElement && optionEl.dataset.dropdownOption) {
          event.preventDefault();
          const optionValue = optionEl.dataset.dropdownOption;
          const selectedOption = options.find((opt) => opt.value === optionValue);
          if (selectedOption) {
            handleSelect(selectedOption);
          }
        }
        return;
      }
    };

    list.addEventListener('keydown', onKeyDown);
    return () => list.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange, handleSelect, options]);

  return (
    <div
      ref={ref}
      {...rest}
      className={cx('ui-dropdown', className, {
        'ui-dropdown--open': open,
      })}
    >
      <div className="ui-dropdown__trigger">
        <button
          ref={buttonRef}
          type="button"
          className={cx('ui-dropdown__button', {
            'ui-dropdown__button--open': open,
          })}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={`ui-dropdown-list-${generated}`}
          aria-label={ariaLabel || label}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(!open);
            onOpenChange?.(!open);
          }}
        >
          {label || 'Sélectionner'}
          <span className="ui-dropdown__icon" aria-hidden="true">
            ▾
          </span>
        </button>
      </div>

      {open && (
        <div
          ref={listRef}
          role="listbox"
          id={`ui-dropdown-list-${generated}`}
          className="ui-dropdown__list"
          aria-label={ariaLabel}
        >
          {options.map((option) => (
            <div
              key={option.value}
              role="option"
              aria-selected={effectiveValue === option.value}
              data-dropdown-option={option.value}
              tabIndex={0}
              className={cx('ui-dropdown__option', {
                'ui-dropdown__option--disabled': option.disabled,
              })}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                if (!option.disabled) {
                  handleSelect(option);
                }
              }}
            >
              {option.label}
            </div>
          ))}
          {options.length === 0 && (
            <div className="ui-dropdown__option ui-dropdown__option--empty" role="none">
              Aucune option
            </div>
          )}
        </div>
      )}
    </div>
  );
});
