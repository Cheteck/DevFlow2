import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FormField } from './FormField.js';
import { Input } from './Input.js';

describe('FormField', () => {
  it('wires its generated id, hint and error into the nested input', () => {
    const html = renderToStaticMarkup(
      <FormField id="fullname" label="Full name" hint="As on your ID" error="Required">
        <Input />
      </FormField>,
    );
    expect(html).toContain('for="fullname"');
    expect(html).toContain('id="fullname"');
    expect(html).toContain('aria-describedby="fullname-hint fullname-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
  });

  it('marks the label as required when the field is required', () => {
    const html = renderToStaticMarkup(
      <FormField id="email" label="Email" required>
        <Input />
      </FormField>,
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('*');
  });
});
