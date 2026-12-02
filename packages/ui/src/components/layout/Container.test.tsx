import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Container } from './Container.js';

describe('Container', () => {
  it('renders a main landmark with a responsive width variant', () => {
    const html = renderToStaticMarkup(
      <Container size="md" className="page" aria-label="Main content">
        Hello
      </Container>,
    );
    expect(html).toContain('<main');
    expect(html).toContain('ui-container--md');
    expect(html).toContain('class="ui-container ui-container--md page"');
    expect(html).toContain('aria-label="Main content"');
  });

  it('forwards native attributes', () => {
    const html = renderToStaticMarkup(<Container id="app" data-testid="container" />);
    expect(html).toContain('id="app"');
    expect(html).toContain('data-testid="container"');
  });
});
