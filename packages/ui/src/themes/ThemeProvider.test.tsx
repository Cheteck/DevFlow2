import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from './ThemeProvider.js';
import { useTheme } from '../hooks/useTheme.js';

function ThemeProbe() {
  const theme = useTheme();
  return <span>{`${theme.name}:${theme.mode}`}</span>;
}

describe('ThemeProvider', () => {
  it('marks the subtree with the resolved mode and variant', () => {
    const html = renderToStaticMarkup(
      <ThemeProvider variant="ijideals" mode="dark" className="app">
        <ThemeProbe />
      </ThemeProvider>,
    );
    expect(html).toContain('data-ui-theme="dark"');
    expect(html).toContain('data-ui-variant="ijideals"');
    expect(html).toContain('class="ui-theme app"');
    expect(html).toContain('ijideals:dark');
  });

  it('injects the theme tokens as a style element', () => {
    const html = renderToStaticMarkup(
      <ThemeProvider mode="dark">
        <span>content</span>
      </ThemeProvider>,
    );
    expect(html).toContain('<style>');
    expect(html).toContain('--ui-color-primary:');
  });

  it('throws a clear error when useTheme is used outside a provider', () => {
    expect(() => renderToStaticMarkup(<ThemeProbe />)).toThrow(/ThemeProvider/);
  });
});
