/**
 * @project AncestorTree
 * @file src/components/providers/theme-provider.tsx
 * @description Light/Dark theme provider wrapping next-themes
 * @version 1.0.0
 * @updated 2026-12-29
 */

'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';

interface ThemeProviderProps {
  children: React.ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
