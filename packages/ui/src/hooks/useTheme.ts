import { useContext } from 'react';
import { ThemeContext } from '../themes/ThemeContext.js';

export function useThemeContext() {
  return useContext(ThemeContext);
}

export function useTheme() {
  const theme = useThemeContext();
  if (!theme) throw new Error('useTheme must be used within a ThemeProvider');
  return theme;
}
