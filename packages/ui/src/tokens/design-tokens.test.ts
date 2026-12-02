import { describe, expect, it } from 'vitest';
import { baseTokens } from './design-tokens.js';
import { flattenTokens, tokensToCssVars } from './css-vars.js';

describe('design tokens', () => {
  it('exposes every token category used by the components', () => {
    expect(Object.keys(baseTokens.colors).length).toBeGreaterThan(10);
    expect(baseTokens.space.md).toBeTruthy();
    expect(baseTokens.radius.full).toBeTruthy();
    expect(baseTokens.zIndex.overlay).toBeGreaterThan(0);
    expect(baseTokens.breakpoints.lg).toBeTruthy();
  });

  it('flattens nested tokens to kebab-case CSS custom properties', () => {
    const flat = flattenTokens(baseTokens);
    expect(flat['--ui-color-primary']).toBeTruthy();
    expect(flat['--ui-space-md']).toBeTruthy();
    expect(flat['--ui-font-size-md']).toBeTruthy();
    expect(flat['--ui-z-overlay']).toBeTruthy();
  });

  it('serializes tokens into a scoped CSS rule with overridable values', () => {
    const css = tokensToCssVars(baseTokens, '.ui-theme');
    expect(css).toContain('.ui-theme{');
    expect(css).toContain('--ui-color-primary:');
    expect(css).toContain('--ui-radius-md:');
    expect(css.endsWith('}')).toBe(true);
  });
});
