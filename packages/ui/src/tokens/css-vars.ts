import type { DesignTokens } from './design-tokens.js';

export type FlatTokens = Record<string, string>;

const GROUP_ALIASES: Record<string, string> = {
  colors: 'color',
  fontSize: 'font-size',
  zIndex: 'z',
  breakpoints: 'breakpoint',
};

const kebab = (value: string): string => value.replace(/([A-Z])/g, '-$1').toLowerCase();

/** Convertit l'arbre de tokens en propriétés CSS personnalisées planes. */
export function flattenTokens(tokens: DesignTokens): FlatTokens {
  const flat: FlatTokens = {};
  for (const [groupName, group] of Object.entries(tokens)) {
    const prefix = GROUP_ALIASES[groupName] ?? groupName;
    for (const [tokenName, value] of Object.entries(group)) {
      flat[`--ui-${kebab(prefix)}-${kebab(tokenName)}`] = String(value);
    }
  }
  return flat;
}

/** Sérialise les tokens dans une règle CSS ciblant le sélecteur donné. */
export function tokensToCssVars(tokens: DesignTokens, selector = ':root'): string {
  const declarations = Object.entries(flattenTokens(tokens))
    .map(([property, value]) => `${property}:${value}`)
    .join(';');
  return `${selector}{${declarations};}`;
}
