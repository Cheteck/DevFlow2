import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { IconButton } from './IconButton.js';

describe('IconButton', () => {
  it('always exposes an accessible name for the icon-only control', () => {
    const html = renderToStaticMarkup(<IconButton label="Close">×</IconButton>);
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('type="button"');
    expect(html).toContain('ui-icon-button');
    expect(html).toContain('>x</button>'.replace('x', '×'));
  });

  it('forwards disabled and pressed state', () => {
    const html = renderToStaticMarkup(
      <IconButton label="Mute" disabled aria-pressed="true" data-testid="mute" />,
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('data-testid="mute"');
  });
});
