import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Badge } from './Badge.js';

describe('Badge', () => {
  it('renders a semantic tone variant', () => {
    const html = renderToStaticMarkup(<Badge tone="success">Active</Badge>);
    expect(html).toContain('<span');
    expect(html).toContain('ui-badge--success');
    expect(html).toContain('Active');
  });

  it('names an icon-only badge', () => {
    const html = renderToStaticMarkup(<Badge dot label="Notifications" />);
    expect(html).toContain('aria-label="Notifications"');
    expect(html).toContain('ui-badge--dot');
  });
});
