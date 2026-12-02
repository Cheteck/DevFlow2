import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Card } from './Card.js';

describe('Card', () => {
  it('uses a neutral div by default and forwards native attributes', () => {
    const html = renderToStaticMarkup(<Card id="c1" data-testid="card">Body</Card>);
    expect(html).toContain('<div');
    expect(html).toContain('id="c1"');
    expect(html).toContain('data-testid="card"');
    expect(html).toContain('ui-card');
  });

  it('supports a semantic element and elevation/padding variants', () => {
    const html = renderToStaticMarkup(
      <Card as="article" elevation={2} padding="lg" aria-label="Stat card">
        Body
      </Card>,
    );
    expect(html).toContain('<article');
    expect(html).toContain('ui-card--elevation-2');
    expect(html).toContain('ui-card--padding-lg');
    expect(html).toContain('aria-label="Stat card"');
  });
});
