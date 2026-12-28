'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  isThemePreference,
  nextThemePreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemePreference,
} from './theme.ts'

type ThemeContextValue = {
  preference: ThemePreference
  resolved: ResolvedTheme
  cyclePreference: () => void
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

function applyTheme(preference: ThemePreference, systemPrefersDark: boolean): void {
  const resolved = resolveTheme(preference, systemPrefersDark)
  const root = document.documentElement
  const changed = root.dataset.theme !== resolved
  root.dataset.theme = resolved
  root.dataset.themePreference = preference
  root.style.colorScheme = resolved
  // 切换主题时文字与底色须同时生效，避免深色文字短暂叠在深色背景上。
  if (changed && typeof CSSTransition !== 'undefined') {
    for (const transition of document.getAnimations()) {
      if (
        transition instanceof CSSTransition &&
        ['background-color', 'color'].includes(transition.transitionProperty)
      ) {
        transition.finish()
      }
    }
  }
}

function readStoredPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemePreference(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system')
  const [systemDark, setSystemDark] = useState(false)
  const preferenceRef = useRef<ThemePreference>('system')
  const systemDarkRef = useRef(false)

  const commit = useCallback((next: ThemePreference) => {
    preferenceRef.current = next
    setPreferenceState(next)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // 存储不可用时仍保留当前页面的主题切换。
    }
    applyTheme(next, systemDarkRef.current)
  }, [])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    systemDarkRef.current = media.matches
    setSystemDark(media.matches)
    const stored = readStoredPreference()
    preferenceRef.current = stored
    setPreferenceState(stored)
    applyTheme(stored, media.matches)

    const onMediaChange = (event: MediaQueryListEvent) => {
      systemDarkRef.current = event.matches
      setSystemDark(event.matches)
      applyTheme(preferenceRef.current, event.matches)
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== THEME_STORAGE_KEY) return
      const next = isThemePreference(event.newValue) ? event.newValue : 'system'
      preferenceRef.current = next
      setPreferenceState(next)
      applyTheme(next, systemDarkRef.current)
    }
    media.addEventListener('change', onMediaChange)
    window.addEventListener('storage', onStorage)
    return () => {
      media.removeEventListener('change', onMediaChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const cyclePreference = useCallback(() => {
    commit(nextThemePreference(preferenceRef.current))
  }, [commit])

  const resolved = resolveTheme(preference, systemDark)
  const value = useMemo<ThemeContextValue>(
    () => ({ preference, resolved, cyclePreference }),
    [preference, resolved, cyclePreference],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('ThemeToggle 必须位于 ThemeProvider 内')
  return value
}
