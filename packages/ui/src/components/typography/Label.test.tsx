import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Label } from './Label.js';

describe('Label', () => {
  it('associates itself with a control and marks required fields', () => {
    const html = renderToStaticMarkup(
      <Label htmlFor="email" required>
        Email
      </Label>,
    );
    expect(html).toContain('for="email"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('Email');
  });

  it('forwards native attributes', () => {
    const html = renderToStaticMarkup(<Label htmlFor="name" className="custom">Name</Label>);
    expect(html).toContain('class="ui-label custom"');
  });
});
