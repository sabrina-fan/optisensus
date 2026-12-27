import { expect, type Page, type Locator } from '@playwright/test'

export async function captureThemes(page: Page, target: Locator, name: string, firstScreen = false) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({
      colorScheme,
      reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
    })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await target.evaluate(
        (el, fromTop) =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => {
              if (fromTop) window.scrollTo({ top: 0, behavior: 'instant' })
              else el.scrollIntoView({ block: 'center', behavior: 'instant' })
              requestAnimationFrame(() => resolve())
            }),
          ),
        firstScreen || (name === 'editor' && width === 1440),
      )
      await expect(target).toBeInViewport()
      if (name === 'after/editor') await assertCutRoomVisible(page)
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
  await captureThemes(page, page.locator('main'), 'after/' + name, true)
}

export async function checkCutRoom(page: Page) {
  await captureEntry(page, 'editor')
  const assets = page.getByRole('region', { name: '工程素材' })
  const stage = page.getByTestId('editor-preview-stage')
  const params = page.getByRole('region', { name: '剪辑参数与修订' })
  const timeline = page.getByRole('region', { name: '工程时间轴' })
  await expect(assets).toBeInViewport({ ratio: 0.99, timeout: 1000 })
  await expect(stage).toBeInViewport({ ratio: 0.99, timeout: 1000 })
  await expect(params).toBeInViewport({ ratio: 0.5, timeout: 1000 })
  await expect(timeline).toBeInViewport({ ratio: 0.5, timeout: 1000 })
  const [assetsBox, stageBox, paramsBox, timelineBox] = await Promise.all([
    assets.boundingBox(),
    stage.boundingBox(),
    params.boundingBox(),
    timeline.boundingBox(),
  ])
  if (!assetsBox || !stageBox || !paramsBox || !timelineBox) throw new Error('工程剪辑分区不可见')
  expect(assetsBox.x).toBeLessThan(stageBox.x)
  expect(stageBox.x + stageBox.width).toBeLessThanOrEqual(paramsBox.x)
  expect(stageBox.y).toBeLessThan(timelineBox.y)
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

export async function checkInterrupt(page: Page) {
  const cursor = page.getByRole('slider', { name: '工程播放头' })
  const frame = await cursor.inputValue()
  const menu = page.getByRole('button', { name: /项目工具/u })
  await menu.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.locator('#cy-tools a:focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  const grip = page.getByRole('separator', { name: '调整工程素材宽度' })
  const width = await grip.getAttribute('aria-valuenow')
  await grip.focus()
  await grip.hover()
  const box = await grip.boundingBox()
  if (!box || !width) throw new Error('素材面板不可见')
  await page.mouse.down()
  await page.mouse.move(box.x + 50, box.y + 30)
  await expect(grip).not.toHaveAttribute('aria-valuenow', width)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(grip).toHaveAttribute('aria-valuenow', width)
  await page.getByRole('link', { name: '工程交接', exact: true }).press('Enter')
  const handoff = page.getByTestId('editor-handoff-panel')
  await expect(handoff).toBeFocused()
  await handoff.getByRole('link', { name: '返回剪辑台' }).press('Enter')
  await expect(page.getByRole('navigation', { name: '工程交付' })).toBeFocused()
  await expect(cursor).toHaveValue(frame)
}

async function assertCutRoomVisible(page: Page) {
  const stage = page.getByTestId('editor-preview-stage')
  const video = page.getByTestId('editor-preview-video')
  await expect
    .poll(() =>
      video.evaluate(
        (el) =>
          el instanceof HTMLVideoElement &&
          el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          !el.seeking,
      ),
    )
    .toBe(true)
  const track = page.getByRole('region', { name: '工程时间轴' })
  for (const el of [stage, track, page.getByRole('button', { name: '插入 首秒替换图' })]) {
    await expect.soft(el).toBeInViewport({ ratio: 0.99, timeout: 1000 })
  }
}
