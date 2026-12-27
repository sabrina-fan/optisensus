import { expect, type Locator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

function trackInteractions() {
  const frames: number[] = []
  const inputs: number[] = []
  const longTasks: number[] = []
  const observer = new PerformanceObserver((list) => {
    for (const item of list.getEntries()) longTasks.push(item.duration)
  })
  observer.observe({ type: 'longtask' })
  let last = 0
  let frame = 0
  function sample(time: number) {
    if (last) frames.push(time - last)
    last = time
    frame = requestAnimationFrame(sample)
  }
  function input(event: Event) {
    inputs.push(performance.now() - event.timeStamp)
  }
  window.addEventListener('pointermove', input)
  window.addEventListener('keydown', input)
  frame = requestAnimationFrame(sample)
  return () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', input)
    window.removeEventListener('keydown', input)
    return { frames, inputs, longTasks }
  }
}

export async function dragAndCancel(page: Page, handle: Locator, start: number, dir: string) {
  await handle.scrollIntoViewIfNeeded()
  const box = await handle.boundingBox()
  if (!box) throw new Error('侧栏分隔条不可见')
  const x = box.x + box.width / 2
  const y = Math.max(120, box.y + 20)
  const stop = await page.evaluateHandle(trackInteractions)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 65, y, { steps: 16 })
  await expect(handle).toHaveAttribute('aria-valuenow', String(start + 65))
  await page.mouse.move(x + 20, y, { steps: 12 })
  await expect(handle).toHaveAttribute('aria-valuenow', String(start + 20))
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', String(start))
  const metrics = await stop.evaluate((finish) => finish())
  await stop.dispose()
  expect(metrics.inputs.length).toBeGreaterThan(1)
  expect(metrics.frames.length).toBeGreaterThan(1)
  await writeFile(dir + '/panel-ms.json', JSON.stringify(metrics))
}
