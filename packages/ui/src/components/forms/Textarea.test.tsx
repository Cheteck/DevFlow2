import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Textarea } from './Textarea.js';

describe('Textarea', () => {
  it('renders a labelled textarea with rows and native attributes', () => {
    const html = renderToStaticMarkup(
      <Textarea label="Bio" id="bio" rows={4} name="bio" placeholder="Tell us" />,
    );
    expect(html).toContain('<textarea');
    expect(html).toContain('rows="4"');
    expect(html).toContain('name="bio"');
    expect(html).toContain('aria-labelledby="bio-label"');
    expect(html).toContain('id="bio-label"');
  });

  it('exposes an error to assistive technologies', () => {
    const html = renderToStaticMarkup(
      <Textarea label="Bio" id="bio" error="Too short" />,
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="bio-error"');
    expect(html).toContain('role="alert"');
  });
});
