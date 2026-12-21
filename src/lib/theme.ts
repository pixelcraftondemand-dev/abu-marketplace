import { tellAppTheme } from './nativeApp';

export type ThemeMode = 'light' | 'dark';
/** What the visitor chose. "system" follows the phone or computer, and is the default. */
export type ThemePreference = ThemeMode | 'system';

const THEME_STORAGE_KEY = 'abu_marketplace_theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

/** The saved choice, or "system" when none was made. */
export function getThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // storage blocked: follow the device
  }
  return 'system';
}

export function saveThemePreference(preference: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // storage blocked: the choice lasts for this visit
  }
}

/** True when the device is set to dark. */
export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(DARK_QUERY).matches);
}

/** Calls back whenever the device switches between light and dark. */
export function watchSystemTheme(onChange: (dark: boolean) => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const query = window.matchMedia(DARK_QUERY);
  const listener = (event: MediaQueryListEvent) => onChange(event.matches);
  query.addEventListener?.('change', listener);
  return () => query.removeEventListener?.('change', listener);
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): ThemeMode {
  return preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
}

/** Applies the look to the page (and the phone app's bars). Saving the choice is separate. */
export function applyTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  // In the phone app, the strip behind the phone's own buttons follows the shop's look.
  tellAppTheme(theme);
}
