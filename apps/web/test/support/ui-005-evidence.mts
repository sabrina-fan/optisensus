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

export async function captureEntry(page: Page, name: string) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.screenshot({ path: '../../.cache/ui005/after/' + name + '-light-1440.png' })
}
export async function checkCutRoom(page: Page) {
  await captureEntry(page, 'editor')
  const stage = page.getByTestId('editor-preview-stage')
  const track = page.getByRole('region', { name: '工程时间轴' })
  for (const el of [stage, track, page.getByRole('button', { name: '插入 首秒替换图' })]) {
    await expect.soft(el).toBeInViewport({ ratio: 0.99, timeout: 1000 })
  }
  const media = page.getByRole('button', { name: '插入 首秒替换图' }).locator('img')
  await expect
    .poll(
      () =>
        media.evaluateAll((nodes) =>
          nodes.some((el) => el instanceof HTMLImageElement && el.naturalWidth > 0),
        ),
      { timeout: 3000 },
    )
    .toBe(true)
  const screen = await page.getByTestId('editor-page').innerText()
  expect(screen).not.toMatch(/\bav_|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/iu)
}
