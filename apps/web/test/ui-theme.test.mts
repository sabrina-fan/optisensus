import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import {
  nextThemePreference,
  resolveTheme,
  THEME_LABELS,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  themeInitScript,
  isThemePreference,
} from '@optisensus/ui/theme'

const tokensCss = readFileSync(resolve(import.meta.dirname, '../../../packages/ui/src/tokens.css'), 'utf8')

function parseTokens(block: string): Map<string, string> {
  const tokens = new Map<string, string>()
  for (const match of block.matchAll(/(--os-color-[a-z0-9-]+)\s*:\s*([^;]+);/gu)) {
    const name = match[1]
    const value = match[2]
    if (name && value) tokens.set(name, value.trim().toLowerCase())
  }
  return tokens
}

function themeTokens(theme: 'light' | 'dark'): Map<string, string> {
  const selector = theme === 'light' ? ":root,\n[data-theme='light']" : "[data-theme='dark']"
  const start = tokensCss.indexOf(selector)
  assert.notEqual(start, -1, `缺少 ${theme} 令牌选择器`)
  const end = tokensCss.indexOf('}', start)
  assert.notEqual(end, -1, `缺少 ${theme} 令牌块结束`)
  return parseTokens(tokensCss.slice(start, end))
}

function luminance(hex: string): number {
  const value = hex.replace('#', '')
  assert.match(value, /^[0-9a-f]{6}$/u, `令牌颜色必须是 6 位 HEX：${hex}`)
  const channels = [0, 2, 4].map((index) => Number.parseInt(value.slice(index, index + 2), 16) / 255)
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!
}

function contrast(foreground: string, background: string): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (lighter! + 0.05) / (darker! + 0.05)
}

test('主题偏好解析为明确浅色深色，并保留跟随系统语义', () => {
  assert.deepEqual([...THEME_PREFERENCES], ['system', 'light', 'dark'])
  assert.equal(THEME_STORAGE_KEY, 'optisensus.theme')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(nextThemePreference('system'), 'light')
  assert.equal(nextThemePreference('light'), 'dark')
  assert.equal(nextThemePreference('dark'), 'system')
  assert.equal(isThemePreference('system'), true)
  assert.equal(isThemePreference('sepia'), false)
  assert.equal(isThemePreference(null), false)
  assert.deepEqual({ ...THEME_LABELS }, { system: '跟随系统', light: '浅色', dark: '深色' })
})

test('首屏主题脚本在绘制前写入主题偏好、解析结果与 color-scheme', () => {
  type FakeRoot = {
    dataset: Record<string, string>
    style: Record<string, string>
  }
  function execute(stored: string | null, prefersDark: boolean): FakeRoot {
    const root: FakeRoot = { dataset: {}, style: {} }
    const document = { documentElement: root }
    const window = {
      localStorage: {
        getItem(key: string) {
          assert.equal(key, THEME_STORAGE_KEY)
          return stored
        },
      },
      matchMedia(query: string) {
        assert.equal(query, '(prefers-color-scheme: dark)')
        return { matches: prefersDark }
      },
    }
    runInNewContext(themeInitScript, { window, document })
    return root
  }
  assert.deepEqual(execute(null, true).dataset, { theme: 'dark', themePreference: 'system' })
  assert.equal(execute(null, true).style.colorScheme, 'dark')
  assert.deepEqual(execute('light', true).dataset, { theme: 'light', themePreference: 'light' })
  assert.deepEqual(execute('dark', false).dataset, { theme: 'dark', themePreference: 'dark' })
  assert.deepEqual(execute('corrupted', true).dataset, { theme: 'dark', themePreference: 'system' })
  assert.match(themeInitScript, /localStorage/u)
  assert.match(themeInitScript, /prefers-color-scheme: dark/u)
})

test('浅色与深色语义令牌满足正文、状态、链接、焦点与非文本对比度', () => {
  const normalPairs: readonly [string, string][] = [
    ['text', 'bg'],
    ['text', 'surface'],
    ['text', 'surface-muted'],
    ['text-muted', 'surface'],
    ['text-muted', 'surface-muted'],
    ['text-subtle', 'surface'],
    ['accent', 'surface'],
    ['accent-hover', 'surface'],
    ['on-accent', 'accent'],
    ['accent-soft-text', 'accent-soft'],
    ['success', 'success-bg'],
    ['warning', 'warning-bg'],
    ['danger', 'danger-bg'],
    ['info', 'info-bg'],
  ]
  const nonTextPairs: readonly [string, string][] = [
    ['focus', 'surface'],
    ['focus', 'bg'],
    ['border-strong', 'surface'],
    ['border-strong', 'surface-muted'],
    ['accent', 'surface'],
  ]
  for (const theme of ['light', 'dark'] as const) {
    const tokens = themeTokens(theme)
    for (const [foreground, background] of normalPairs) {
      const fg = tokens.get(`--os-color-${foreground}`)
      const bg = tokens.get(`--os-color-${background}`)
      assert.ok(fg && bg, `${theme} 缺少令牌 ${foreground}/${background}`)
      assert.ok(
        contrast(fg, bg) >= 4.5,
        `${theme} ${foreground} on ${background} 对比度 ${contrast(fg, bg).toFixed(2)} 低于 4.5`,
      )
    }
    for (const [foreground, background] of nonTextPairs) {
      const fg = tokens.get(`--os-color-${foreground}`)
      const bg = tokens.get(`--os-color-${background}`)
      assert.ok(fg && bg, `${theme} 缺少非文本令牌 ${foreground}/${background}`)
      assert.ok(
        contrast(fg, bg) >= 3,
        `${theme} ${foreground} on ${background} 对比度 ${contrast(fg, bg).toFixed(2)} 低于 3`,
      )
    }
  }
  assert.notEqual(
    themeTokens('light').get('--os-color-surface'),
    themeTokens('dark').get('--os-color-surface'),
  )
})
