import { expect, type Page, type Locator } from '@playwright/test'

export async function captureThemes(page: Page, target: Locator, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({
      colorScheme,
      reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
    })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await target.evaluate(
        (el) =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => {
              el.scrollIntoView({ block: 'center', behavior: 'instant' })
              requestAnimationFrame(() => resolve())
            }),
          ),
      )
      await expect(target).toBeInViewport()
      await page.screenshot({ path: '../../.cache/ui005/' + name + '-' + colorScheme + '-' + width + '.png' })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect.soft(overflow, name + ' ' + colorScheme + ' ' + width).toBeLessThanOrEqual(0)
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
}

export async function recordInteraction(page: Page, action: () => Promise<void>) {
  const session = await page.evaluateHandle(() => {
    const frames: number[] = []
    const tasks: number[] = []
    const delays: number[] = []
    const observer = new PerformanceObserver((list) =>
      tasks.push(...list.getEntries().map((e) => e.duration)),
    )
    observer.observe({ type: 'longtask' })
    let previous = performance.now()
    function frame() {
      const now = performance.now()
      frames.push(now - previous)
      previous = now
      id = requestAnimationFrame(frame)
    }
    let id = requestAnimationFrame(frame)
    const input = (e: Event) => delays.push(performance.now() - e.timeStamp)
    document.addEventListener('pointerdown', input, true)
    document.addEventListener('keydown', input, true)
    return () => {
      cancelAnimationFrame(id)
      observer.disconnect()
      document.removeEventListener('pointerdown', input, true)
      document.removeEventListener('keydown', input, true)
      return { frames, tasks, delays }
    }
  })
  await action()
  const { frames, tasks, delays } = await session.evaluate((stop) => stop())
  await session.dispose()
  expect(delays.length).toBeGreaterThan(0)
  expect(frames.length).toBeGreaterThan(0)
  console.log(
    'UI-005 ms',
    JSON.stringify({
      frames: frames.length,
      frameP95: frames.sort((a, b) => a - b)[Math.floor(frames.length * 0.95)],
      tasks,
      maxInputDelay: Math.max(...delays),
    }),
  )
}
