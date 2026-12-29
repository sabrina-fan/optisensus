import { expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const evidence = resolve('../../.cache/ui-state-foundation-1229')

type Theme = 'light' | 'dark'

export async function captureClientActionLayouts(
  page: Page,
  options: {
    readonly targetTestId: string
    readonly filenamePrefix: string
    readonly applyTheme: (page: Page, theme: Theme) => Promise<void>
  },
): Promise<void> {
  mkdirSync(evidence, { recursive: true })
  const target = page.getByTestId(options.targetTestId)
  const requests: string[] = []
  const record = (request: { method(): string; url(): string }) => {
    requests.push(request.method() + ' ' + request.url())
  }
  page.on('request', record)
  try {
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : width === 820 ? 1180 : 900 })
      for (const theme of ['light', 'dark'] as const) {
        await options.applyTheme(page, theme)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
          true,
        )
        expect(await target.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
        await page.screenshot({
          path: resolve(evidence, `${options.filenamePrefix}-${width}-${theme}.png`),
          fullPage: true,
        })
      }
    }
  } finally {
    page.off('request', record)
  }
  expect(requests).toEqual([])
}
