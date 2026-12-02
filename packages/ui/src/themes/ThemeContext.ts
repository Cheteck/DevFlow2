import { createContext } from 'react';
import type { ResolvedTheme } from './theme-resolver.js';

export const ThemeContext = createContext<ResolvedTheme | null>(null);
