import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Switch } from './Switch.js';

describe('Switch', () => {
  it('exposes the switch role and its checked state', () => {
    const html = renderToStaticMarkup(<Switch label="Dark mode" checked />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('type="button"');
    expect(html).toContain('Dark mode');
  });

  it('distinguishes the off state from the on state', () => {
    const html = renderToStaticMarkup(<Switch label="Notifications" checked={false} />);
    expect(html).toContain('aria-checked="false"');
  });

  it('forwards disabled and native attributes', () => {
    const html = renderToStaticMarkup(
      <Switch label="Sync" aria-label="Synchronisation" disabled data-testid="sync" />,
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-label="Synchronisation"');
    expect(html).toContain('data-testid="sync"');
  });
});
