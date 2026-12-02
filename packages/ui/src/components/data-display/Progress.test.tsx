import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Progress } from './Progress.js';

describe('Progress', () => {
  it('exposes determinate values through ARIA', () => {
    const html = renderToStaticMarkup(
      <Progress label="Upload" value={35} max={100} data-testid="progress" />,
    );
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="35"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain('aria-label="Upload"');
    expect(html).toContain('data-testid="progress"');
  });

  it('omits aria-valuenow when indeterminate', () => {
    const html = renderToStaticMarkup(<Progress label="Loading" indeterminate />);
    expect(html).toContain('role="progressbar"');
    expect(html).not.toContain('aria-valuenow');
    expect(html).toContain('ui-progress--indeterminate');
  });
});
