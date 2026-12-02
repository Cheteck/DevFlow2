import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../lib/contrast.js';
import { resolveTheme } from './theme-resolver.js';

/** WCAG 1.4.3 : 4.5:1 minimum pour le texte courant. */
describe('theme contrast (WCAG AA)', () => {
  for (const name of ['mosaix', 'ijideals'] as const) {
    for (const mode of ['light', 'dark'] as const) {
      it(`${name}/${mode} keeps text and controls above 4.5:1`, () => {
        const { colors } = resolveTheme(name, mode).tokens;
        expect(contrastRatio(colors.foreground, colors.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colors.muted, colors.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colors.primaryContrast, colors.primary)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
