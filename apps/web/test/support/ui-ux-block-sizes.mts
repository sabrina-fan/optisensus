import { expect, type Page } from '@playwright/test'

export async function* screenSizes(page: Page) {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      yield { width, colorScheme }
    }
  }
}
