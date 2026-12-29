import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
export const STAGE = process.env.CY_STATE_SCREENSHOT_STAGE === 'post' ? 'post' : 'pre'
const SCREENSHOT_ROOT = resolve(REPO_ROOT, '.cache/cy-frame-approval-1229/screens', STAGE)

type MatrixOptions = {
  readonly widths?: readonly number[]
  readonly themes?: readonly ('light' | 'dark')[]
}

export async function captureMatrix(page: Page, name: string, options: MatrixOptions = {}): Promise<void> {
  await mkdir(SCREENSHOT_ROOT, { recursive: true })
  const widths = options.widths ?? [390, 820, 1440]
  const themes = options.themes ?? ['light', 'dark']
  for (const colorScheme of themes) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await page.evaluate(() => document.fonts.ready)
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await page.screenshot({
        path: resolve(SCREENSHOT_ROOT, `${name}-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

export async function addCookieHeader(page: Page, cookie: string, url: string): Promise<void> {
  await page.context().clearCookies()
  const first = cookie.split(';')[0]!
  const split = first.indexOf('=')
  await page.context().addCookies([{ name: first.slice(0, split), value: first.slice(split + 1), url }])
}

export async function verifyProjectNavigationFocus(page: Page): Promise<void> {
  const trigger = page.getByRole('button', { name: /项目导航/u })
  if ((await trigger.count()) === 0) return
  await trigger.focus()
  await page.keyboard.press('Enter')
  const menu = page.getByRole('navigation', { name: '项目导航' })
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()
}
