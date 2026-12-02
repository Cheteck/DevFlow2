import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Select } from './Select.js';

describe('Select', () => {
  it('renders native options and forwards the selected value', () => {
    const html = renderToStaticMarkup(
      <Select
        label="Country"
        id="country"
        options={[
          { value: 'fr', label: 'France' },
          { value: 'be', label: 'Belgique', disabled: true },
        ]}
        defaultValue="fr"
      />,
    );
    expect(html).toContain('<select');
    expect(html).toContain('<option value="fr"');
    expect(html).toContain('France</option>');
    expect(html).toContain('disabled=""');
  });

  it('supports a placeholder option and error description', () => {
    const html = renderToStaticMarkup(
      <Select
        label="Country"
        id="country"
        placeholder="Choose…"
        error="Required"
        options={[{ value: 'fr', label: 'France' }]}
      />,
    );
    expect(html).toContain('<option value=""');
    expect(html).toContain('Choose…');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="country-error"');
  });
});
