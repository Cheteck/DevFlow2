import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sheets = ['forms.css', 'surfaces.css', 'feedback.css', 'globals.css', 'utilities.css'];
const css = sheets
  .map((file) => readFileSync(new URL(`./${file}`, import.meta.url), 'utf8'))
  .join('\n');

/** Empêche qu'un composant soit livré sans règle CSS correspondante. */
describe('style contract', () => {
  it.each([
    'ui-button',
    'ui-icon-button',
    'ui-input',
    'ui-textarea',
    'ui-select',
    'ui-checkbox',
    'ui-switch',
    'ui-form-field',
    'ui-label',
    'ui-container',
    'ui-card',
    'ui-modal',
    'ui-alert',
    'ui-spinner',
    'ui-badge',
    'ui-progress',
  ])('defines styles for .%s', (className) => {
    expect(css).toContain(`.${className}`);
  });

  it('supports dark mode and reduced motion', () => {
    expect(css).toContain("[data-ui-theme='dark']");
    expect(css).toContain('prefers-reduced-motion: reduce');
  });
});
