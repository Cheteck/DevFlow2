import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { cx } from '../lib/cx.js';
import type { TokenOverrides } from '../tokens/design-tokens.js';
import type { ThemeName, ThemeMode } from '../types.js';
import { ThemeContext } from './ThemeContext.js';
import { resolveMode, resolveTheme } from './theme-resolver.js';

export interface ThemeProviderProps {
  children: ReactNode;
  variant?: ThemeName;
  mode?: ThemeMode;
  overrides?: TokenOverrides;
  className?: string;
}

export function ThemeProvider({
  children,
  variant = 'mosaix',
  mode = 'light',
  overrides,
  className,
}: ThemeProviderProps) {
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);

  useEffect(() => {
    if (mode !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemPrefersDark(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [mode]);

  const resolvedMode = resolveMode(mode, systemPrefersDark);
  const theme = useMemo(
    () => resolveTheme(variant, resolvedMode, overrides),
    [variant, resolvedMode, overrides],
  );

  return (
    <ThemeContext.Provider value={theme}>
      <style dangerouslySetInnerHTML={{ __html: theme.cssVars }} />
      <div
        className={cx('ui-theme', className)}
        data-ui-theme={theme.mode}
        data-ui-variant={theme.name}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}
