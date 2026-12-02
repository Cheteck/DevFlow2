import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Modal } from './Modal.js';
import { isEscapeKey } from '../../lib/keyboard.js';

describe('Modal', () => {
  it('renders nothing when closed', () => {
    expect(renderToStaticMarkup(<Modal open={false} title="Closed" />)).toBe('');
  });

  it('exposes dialog semantics with labelled title and description', () => {
    const html = renderToStaticMarkup(
      <Modal open title="Confirm" description="Are you sure?" data-testid="modal">
        Body
      </Modal>,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toMatch(/aria-describedby="[^"]+"/);
    expect(html).toContain('Confirm');
    expect(html).toContain('Are you sure?');
    expect(html).toContain('Body');
    expect(html).toContain('data-testid="modal"');
  });

  it('uses alertdialog semantics for destructive confirmations', () => {
    const html = renderToStaticMarkup(
      <Modal open variant="alertdialog" title="Delete everything?">
        Body
      </Modal>,
    );
    expect(html).toContain('role="alertdialog"');
  });

  it('recognises Escape as the dismissal key only', () => {
    expect(isEscapeKey({ key: 'Escape' })).toBe(true);
    expect(isEscapeKey({ key: 'Enter' })).toBe(false);
    expect(isEscapeKey({ key: 'Esc' })).toBe(false);
  });
});
