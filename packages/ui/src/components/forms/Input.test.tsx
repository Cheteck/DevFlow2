import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Input } from './Input.js';

describe('Input', () => {
  it('associates its label with the native input', () => {
    const html = renderToStaticMarkup(<Input label="Email" id="email" />);
    expect(html).toContain('<label for="email"');
    expect(html).toContain('>Email</label>');
    expect(html).toContain('id="email"');
  });

  it('links hint and error via aria-describedby and marks the field invalid', () => {
    const html = renderToStaticMarkup(
      <Input label="Email" id="email" hint="Work address" error="Required" />,
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="email-hint email-error"');
    expect(html).toContain('id="email-hint"');
    expect(html).toContain('id="email-error"');
    expect(html).toContain('role="alert"');
  });

  it('forwards native attributes and applies the size variant', () => {
    const html = renderToStaticMarkup(
      <Input
        type="email"
        name="mail"
        placeholder="you@example.com"
        required
        disabled
        inputSize="sm"
        data-testid="mail"
      />,
    );
    for (const fragment of [
      'type="email"',
      'name="mail"',
      'placeholder="you@example.com"',
      'required=""',
      'disabled=""',
      'ui-input--sm',
      'data-testid="mail"',
    ]) {
      expect(html).toContain(fragment);
    }
  });
});
