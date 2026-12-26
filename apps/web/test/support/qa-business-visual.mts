import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import type { BaselineTheme } from './ui-001-catalog.mts'

export const directory = resolve(root, '.cache/qa-business-visual')

function luminance(color: string) {
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/u.exec(color)
  if (!rgb) throw new Error('无法测量非实色 ' + color)
  const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return (
    0.2126 * linear(Number(rgb[1]) / 255) +
    0.7152 * linear(Number(rgb[2]) / 255) +
    0.0722 * linear(Number(rgb[3]) / 255)
  )
}

export async function readable(target: Locator, theme?: BaselineTheme) {
  await expect(target).toBeVisible()
  if (!theme) await target.scrollIntoViewIfNeeded()
  await expect.soft(target).toBeInViewport({ ratio: 1 })
  const { foreground, background, clipped } = await target.evaluate((node) => {
    let surface = node
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)')
      surface = surface.parentElement
    const range = document.createRange()
    range.selectNodeContents(node)
    const box = node.getBoundingClientRect()
    const lines = Array.from(range.getClientRects())
    return {
      foreground: getComputedStyle(node).color,
      background: getComputedStyle(surface).backgroundColor,
      clipped:
        lines.length === 0 ||
        lines.some(
          (line) =>
            line.left < box.left - 1 ||
            line.right > box.right + 1 ||
            line.top < box.top - 1 ||
            line.bottom > box.bottom + 1,
        ),
    }
  })
  const text = luminance(foreground)
  const base = luminance(background)
  const label = await target.innerText()
  expect.soft(clipped, label + ' 文字裁剪').toBe(false)
  expect
    .soft((Math.max(text, base) + 0.05) / (Math.min(text, base) + 0.05), label + ' 对比度')
    .toBeGreaterThanOrEqual(4.5)
  if (theme)
    expect.soft(text > base, label + ' 业务区主题 ' + foreground + ' / ' + background).toBe(theme === 'dark')
}

export async function capture(page: Page, name: string, target: Locator, theme: BaselineTheme) {
  await target.evaluate(async (node) => {
    await document.fonts.ready
    // 保留页面左边界，避免自动横向滚动掩盖窄屏越界。
    const box = node.getBoundingClientRect()
    window.scrollTo(0, window.scrollY + box.top + (box.height - window.innerHeight) / 2)
  })
  await page.screenshot({ path: resolve(directory, name + '.png') })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  const width = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }))
  expect.soft(width.content, '页面横向溢出').toBeLessThanOrEqual(width.viewport)
  await readable(target, theme)
}
