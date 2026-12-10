import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Dropdown } from './Dropdown.js';

describe('Dropdown', () => {
  const options = [
    { value: '1', label: 'Option 1' },
    { value: '2', label: 'Option 2' },
  ];

  it('renders a trigger button with correct ARIA attributes', () => {
    const html = renderToStaticMarkup(<Dropdown label="Select" options={options} />);
    expect(html).toContain('<button');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('Select');
  });

  it('renders closed by default (listbox not present)', () => {
    const html = renderToStaticMarkup(<Dropdown label="Select" options={options} />);
    expect(html).not.toContain('role="listbox"');
  });

  it('renders open when open prop is true', () => {
    const html = renderToStaticMarkup(<Dropdown label="Select" options={options} open={true} />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('role="listbox"');
    expect(html).toContain('Option 1');
    expect(html).toContain('Option 2');
  });

  it('selects the defaultValue option initially (uncontrolled)', () => {
    const html = renderToStaticMarkup(<Dropdown label="Select" options={options} open={true} defaultValue="2" />);
    expect(html).toContain('aria-selected="true"');
    // Exactly one selected option, on Option 2 (not Option 1).
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-selected="true"[^>]*>Option 2|data-dropdown-option="2"[^>]*aria-selected="true"|aria-selected="true"[^>]*data-dropdown-option="2"/);
  });

  it('selects nothing when neither value nor defaultValue is given', () => {
    const html = renderToStaticMarkup(<Dropdown label="Select" options={options} open={true} />);
    expect(html).not.toContain('aria-selected="true"');
  });

  it('controlled value wins over defaultValue', () => {
    const html = renderToStaticMarkup(<Dropdown label="Select" options={options} open={true} value="1" defaultValue="2" />);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toMatch(/data-dropdown-option="1"[^>]*aria-selected="true"|aria-selected="true"[^>]*data-dropdown-option="1"/);
  });

  it('marks disabled options', () => {
    const optionsWithDisabled = [
      { value: '1', label: 'Option 1', disabled: true },
    ];
    const html = renderToStaticMarkup(<Dropdown label="Select" options={optionsWithDisabled} open={true} />);
    expect(html).toContain('ui-dropdown__option--disabled');
  });
});