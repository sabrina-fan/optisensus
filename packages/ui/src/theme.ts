export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'optisensus.theme'
export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark']

export const THEME_LABELS: Readonly<Record<ThemePreference, string>> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色',
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light'
  return preference
}

export function nextThemePreference(current: ThemePreference): ThemePreference {
  if (current === 'system') return 'light'
  if (current === 'light') return 'dark'
  return 'system'
}

// 在首屏绘制前写入主题，避免刷新时先闪浅色再切深色。
export const themeInitScript = `(function(){try{var key='${THEME_STORAGE_KEY}';var raw=window.localStorage.getItem(key);var pref=raw==='light'||raw==='dark'||raw==='system'?raw:'system';var dark=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;var theme=pref==='system'?(dark?'dark':'light'):pref;var root=document.documentElement;root.dataset.theme=theme;root.dataset.themePreference=pref;root.style.colorScheme=theme;}catch(e){}})();`
