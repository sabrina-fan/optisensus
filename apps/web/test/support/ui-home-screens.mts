import { expect, type Page } from '@playwright/test'

export async function checkHomeScreens(
  page: Page,
  scene: 'home' | 'layout' | 'delivered',
  check: (width: number) => Promise<void>,
) {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await check(width)
      await page.screenshot({ path: `../../.cache/ux-home-1229/${scene}-${width}-${colorScheme}.png` })
    }
  }
}
