import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Spinner } from './Spinner.js';

describe('Spinner', () => {
  it('announces its loading state with a polite live region', () => {
    const html = renderToStaticMarkup(<Spinner label="Loading results" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="Loading results"');
  });

  it('is hidden from assistive technology when decorative', () => {
    const html = renderToStaticMarkup(<Spinner decorative />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="status"');
  });
});
