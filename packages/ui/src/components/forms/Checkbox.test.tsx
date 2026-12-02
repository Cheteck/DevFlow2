import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Checkbox } from './Checkbox.js';

describe('Checkbox', () => {
  it('renders a native labelled checkbox', () => {
    const html = renderToStaticMarkup(
      <Checkbox id="terms" label="Accept terms" name="terms" value="yes" defaultChecked />,
    );
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('for="terms"');
    expect(html).toContain('checked=""');
    expect(html).toContain('Accept terms');
    expect(html).toContain('name="terms"');
  });

  it('exposes the mixed state for indeterminate checkboxes', () => {
    const html = renderToStaticMarkup(
      <Checkbox id="all" label="Select all" indeterminate />,
    );
    expect(html).toContain('aria-checked="mixed"');
    expect(html).toContain('data-indeterminate="true"');
  });

  it('announces validation errors', () => {
    const html = renderToStaticMarkup(
      <Checkbox id="terms" label="Accept terms" error="Required" />,
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="terms-error"');
    expect(html).toContain('role="alert"');
  });
});
