import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Alert } from './Alert.js';

describe('Alert', () => {
  it('announces urgent feedback with the alert role', () => {
    const html = renderToStaticMarkup(
      <Alert tone="danger" title="Payment failed">
        Retry later.
      </Alert>,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('ui-alert--danger');
    expect(html).toContain('Payment failed');
  });

  it('announces informational feedback politely', () => {
    const html = renderToStaticMarkup(<Alert title="Saved">Your changes are live.</Alert>);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
  });

  it('offers an accessible dismiss button', () => {
    const html = renderToStaticMarkup(<Alert dismissible dismissLabel="Dismiss alert" title="Tip" />);
    expect(html).toContain('aria-label="Dismiss alert"');
    expect(html).toContain('type="button"');
  });
});
