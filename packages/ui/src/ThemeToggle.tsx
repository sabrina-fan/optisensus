'use client'

import { THEME_LABELS } from './theme.ts'
import { useTheme } from './ThemeProvider.tsx'

export function ThemeToggle({ className }: { className?: string | undefined }) {
  const { preference, cyclePreference } = useTheme()
  const label = THEME_LABELS[preference]
  return (
    <button
      type="button"
      className={
        className
          ? `os-button os-button--ghost os-theme-toggle ${className}`
          : 'os-button os-button--ghost os-theme-toggle'
      }
      onClick={cyclePreference}
      title="点击切换主题：跟随系统、浅色、深色"
      data-testid="theme-toggle"
      data-theme-preference={preference}
    >
      <span className="os-theme-toggle-dot" data-theme-preference={preference} aria-hidden="true" />
      <span>主题：{label}</span>
    </button>
  )
}
