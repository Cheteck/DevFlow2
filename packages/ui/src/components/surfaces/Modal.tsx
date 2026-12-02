import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useRef,
  type HTMLAttributes,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap.js';
import { cx } from '../../lib/cx.js';
import { isEscapeKey } from '../../lib/keyboard.js';
import { IconButton } from '../forms/IconButton.js';

export interface ModalProps extends HTMLAttributes<HTMLDivElement> {
  open: boolean;
  title: string;
  description?: string;
  onClose?: () => void;
  variant?: 'dialog' | 'alertdialog';
  size?: 'sm' | 'md' | 'lg' | 'full';
  closeLabel?: string;
  children?: ReactNode;
}

export const Modal = forwardRef<HTMLDivElement, ModalProps>(function Modal(
  {
    open,
    title,
    description,
    onClose,
    variant = 'dialog',
    size = 'md',
    closeLabel = 'Close dialog',
    className,
    children,
    ...rest
  },
  ref,
) {
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `ui-modal-${generated}-title`;
  const descriptionId = `ui-modal-${generated}-description`;
  const containerRef = useRef<HTMLDivElement | null>(null);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as MutableRefObject<HTMLDivElement | null>).current = node;
    },
    [ref],
  );

  useFocusTrap(open, containerRef);

  useEffect(() => {
    if (!open || typeof document === 'undefined' || !onClose) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEscapeKey(event)) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="ui-modal__backdrop">
      <div
        {...rest}
        ref={setRef}
        role={variant}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : rest['aria-describedby']}
        data-ui-size={size}
        tabIndex={-1}
        className={cx('ui-modal', `ui-modal--${size}`, className)}
      >
        <h2 id={titleId} className="ui-modal__title">
          {title}
        </h2>
        {description && (
          <p id={descriptionId} className="ui-modal__description">
            {description}
          </p>
        )}
        <div className="ui-modal__body">{children}</div>
        {onClose && (
          <IconButton
            label={closeLabel}
            variant="ghost"
            size="icon"
            className="ui-modal__close"
            onClick={onClose}
          >
            ×
          </IconButton>
        )}
      </div>
    </div>
  );
});
