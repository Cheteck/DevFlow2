import { describe, expect, it } from 'vitest';
import { resolveMode, resolveTheme } from './theme-resolver.js';

describe('theme resolver', () => {
  it('resolves system mode from the OS preference', () => {
    expect(resolveMode('light')).toBe('light');
    expect(resolveMode('dark')).toBe('dark');
    expect(resolveMode('system', true)).toBe('dark');
    expect(resolveMode('system', false)).toBe('light');
  });

  it('keeps MosaiX and iJideals identities distinct', () => {
    const mosaix = resolveTheme('mosaix', 'light');
    const ijideals = resolveTheme('ijideals', 'light');
    expect(mosaix.tokens.colors.primary).not.toBe(ijideals.tokens.colors.primary);
    expect(mosaix.name).toBe('mosaix');
    expect(ijideals.name).toBe('ijideals');
  });

  it('switches semantic surface colors with the mode', () => {
    const light = resolveTheme('mosaix', 'light');
    const dark = resolveTheme('mosaix', 'dark');
    expect(light.tokens.colors.background).not.toBe(dark.tokens.colors.background);
    expect(dark.mode).toBe('dark');
    expect(dark.cssVars).toContain('--ui-color-background:');
  });

  it('applies tenant overrides without mutating the base theme', () => {
    const base = resolveTheme('mosaix', 'light');
    const custom = resolveTheme('mosaix', 'light', {
      colors: { primary: '#123456' },
    });
    expect(custom.tokens.colors.primary).toBe('#123456');
    expect(custom.tokens.colors.background).toBe(base.tokens.colors.background);
    expect(base.tokens.colors.primary).not.toBe('#123456');
    expect(custom.cssVars).toContain('--ui-color-primary:#123456');
  });
});
