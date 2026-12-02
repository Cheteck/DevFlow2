import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Button } from './Button.js';

describe('Button', () => {
  it('renders a native button with type="button" by default', () => {
    const html = renderToStaticMarkup(<Button>Save</Button>);
    expect(html).toContain('<button');
    expect(html).toContain('type="button"');
    expect(html).toContain('>Save</button>');
  });

  it('maps variant and size to stable utility class names', () => {
    const html = renderToStaticMarkup(
      <Button variant="danger" size="sm">
        Delete
      </Button>,
    );
    expect(html).toContain('ui-button');
    expect(html).toContain('ui-button--danger');
    expect(html).toContain('ui-button--sm');
  });

  it('forwards native attributes and marks the busy/disabled state', () => {
    const html = renderToStaticMarkup(
      <Button
        type="submit"
        name="action"
        value="save"
        disabled
        loading
        aria-label="Save document"
        data-testid="save-button"
      >
        Save
      </Button>,
    );
    expect(html).toContain('type="submit"');
    expect(html).toContain('name="action"');
    expect(html).toContain('value="save"');
    expect(html).toContain('aria-label="Save document"');
    expect(html).toContain('data-testid="save-button"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-disabled="true"');
  });

  it('merges a caller className without dropping the component classes', () => {
    const html = renderToStaticMarkup(<Button className="custom">Go</Button>);
    expect(html).toContain('class="ui-button');
    expect(html).toContain('custom');
  });
});
