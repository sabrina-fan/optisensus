import { expect, test, type Page, type Request, type Locator } from '@playwright/test'
import { closeParts, startEditorRuntime } from './support/editor-web-infra.mts'
import { createBookEditor, openHtml } from './support/cy-preview-nav.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { waitReadyPreview } from './support/cy-001-editor-flow.mts'
import { parseHandoffList } from '../lib/editor-delivery-model.ts'

test('图书口播镜头按真实分镜定位，退出全屏保留预览和焦点', async ({ page }) => {
  const runtime = await startEditorRuntime({ partSizeBytes: 1024 * 1024 })
  try {
    const { cookie, workspace, target, editor } = await createBookEditor(runtime)
    const origin = runtime.web.base
    const blocked: string[] = []
    await blockExternal(
      page,
      origin,
      blocked,
      [runtime.platform.url, runtime.simulator.url, runtime.gateway.url].map((url) => new URL(url).origin),
    )
    await login(page, origin, cookie)
    const base = origin + editor.replace('/v1/', '/api/')
    const stale = await checkTiming(page, base)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await openHtml(page, origin, workspace, target)
    await checkPreview(page, 'html')
    await page.context().clearPermissions()
    const url = origin + '/workbench/cy/projects/' + target + '/editor?workspaceId=' + workspace
    await page.goto(url)
    await waitReadyPreview(page)
    await checkPreview(page, 'react')
    await page.route(
      '**/editor/handoffs',
      (route) => {
        return route.fulfill({ json: stale })
      },
      { times: 1 },
    )
    await page.reload()
    await waitReadyPreview(page)
    await expect(page.getByTestId('editor-handoff-item')).toHaveCount(1)
    await expect(page.getByRole('button', { name: /定位镜头 /u })).toHaveCount(1)
    await page.reload()
    await waitReadyPreview(page)
    await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
    await expect(page.getByRole('button', { name: /定位镜头 2/u })).toBeEnabled()
    await page.context().clearCookies()
    expect((await page.request.get(base)).status()).toBe(401)
    expect(errors).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await closeParts(runtime)
  }
})

async function checkPreview(page: Page, kind: 'html' | 'react') {
  const second = page.getByRole('button', { name: /定位镜头 2/u })
  const first = page.getByRole('button', { name: /定位镜头 1/u })
  const video = kind === 'html' ? page.locator('video') : page.getByTestId('editor-preview-video')
  const slider = page.getByRole('slider', { name: '工程播放头' })
  const full = page.getByRole('button', { name: '全屏预览' })
  await expect(second).toBeEnabled()
  await expect
    .poll(() => video.evaluate((v) => (v as HTMLVideoElement).readyState), { timeout: 15000 })
    .toBeGreaterThanOrEqual(2)
  const requests: string[] = []
  const record = (req: Request) => {
    if (new URL(req.url()).pathname.startsWith('/api/') && req.resourceType() !== 'media')
      requests.push(req.method() + ' ' + new URL(req.url()).pathname)
  }
  page.on('request', record)
  await second.click()
  await expect(slider).toHaveValue('21')
  await first.click()
  await expect(slider).toHaveValue('0')
  await expect(video).toHaveJSProperty('seeking', false)
  await expect(video).toHaveJSProperty('currentTime', 0)
  await expect(first).toHaveAttribute('aria-current', 'true')
  if (kind === 'react') await expect(page.getByTestId('editor-preview-subtitle')).toHaveText('序章')
  await second.click()
  await expect(slider).toHaveValue('21')
  await expect(second).toHaveAttribute('aria-current', 'true')
  await checkBurst(page)
  await expect(video).toHaveJSProperty('seeking', false)
  await expect(video).toHaveJSProperty('currentTime', 0.7)
  if (kind === 'react') await expect(page.getByTestId('editor-preview-subtitle')).toHaveText('第二章')
  await page.screenshot({ path: '../../.cache/nav/' + kind + '.png' })
  await checkFullscreen(page, kind, { full, video, second, slider })
  page.off('request', record)
  expect(requests).toEqual([])
}

async function checkTiming(page: Page, base: string) {
  const response = await page.request.get(base + '/handoffs')
  expect(response.status()).toBe(200)
  const data: unknown = await response.json()
  if (!data || typeof data !== 'object' || !('handoffs' in data)) throw new Error('缺少交接记录')
  const entry = parseHandoffList(data).handoffs[0]!
  const withEnds = (bookShotEnds: unknown) => ({
    ...data,
    handoffs: [{ ...entry, metadata: { ...entry.metadata, bookShotEnds } }],
  })
  expect(entry.metadata).toMatchObject({ bookShotEnds: [21, 60] })
  for (const ends of [undefined, [], [0, 60], [21, 21], [30, 18], [1.5, 60], ['21', 60]]) {
    const old = withEnds(ends)
    expect(parseHandoffList(old).handoffs[0]?.metadata.bookShotEnds).toBeUndefined()
  }

  return withEnds([21, 61])
}
async function checkBurst(page: Page) {
  // Burst seeks before the decoder has delivered the previous frame.
  const decoded = await page.getByRole('navigation', { name: '镜头列表' }).evaluate((nav) => {
    const media =
      document.querySelector<HTMLVideoElement>('[data-testid="editor-preview-video"]') ??
      document.querySelector('video')!
    const presented = new Promise<number[]>((resolve, reject) => {
      const frames: number[] = []
      const timer = setTimeout(() => reject(new Error('未收到镜头预览帧')), 5000)
      function capture(_: number, frame: VideoFrameCallbackMetadata) {
        frames.push(frame.mediaTime)
        handle = media.requestVideoFrameCallback(capture)
      }
      let handle = media.requestVideoFrameCallback(capture)
      media.addEventListener(
        'seeked',
        () => {
          // The first callback can still describe the frame sent before the last seek.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              clearTimeout(timer)
              media.cancelVideoFrameCallback(handle)
              resolve(frames)
            }),
          )
        },
        { once: true },
      )
    })
    const [a, b] = nav.querySelectorAll('button')
    a!.click()
    b!.click()
    return presented
  })
  expect(decoded.at(-1), JSON.stringify(decoded)).toBeCloseTo(0.7, 5)
}
async function checkFullscreen(
  page: Page,
  kind: 'html' | 'react',
  { full, video, second, slider }: Record<'full' | 'video' | 'second' | 'slider', Locator>,
) {
  for (const rejected of [false, true]) {
    if (rejected)
      await page.evaluate(() => {
        Element.prototype.requestFullscreen = () =>
          Promise.reject(new DOMException('denied', 'NotAllowedError'))
      })
    await full.click()
    await expect(page.getByRole('button', { name: '退出全屏' })).toBeVisible()
    if (!rejected) await expect(page.locator(':fullscreen')).toHaveCount(1)
    await expect(video).toBeInViewport()
    if (kind === 'react') await expect(page.getByTestId('editor-preview-subtitle')).toBeInViewport()
    await expect.poll(() => video.evaluate((v) => v.getBoundingClientRect().height)).toBeGreaterThan(700)
    await page.screenshot({ path: '../../.cache/nav/' + kind + (rejected ? '-fallback' : '-full') + '.png' })
    await page.keyboard.press('Escape')
    await expect(full).toBeFocused()
    await expect(video).toHaveJSProperty('currentTime', 0.7)
    await expect(second).toHaveAttribute('aria-current', 'true')
    await expect(slider).toHaveValue('21')
  }
  if (kind === 'react') {
    await page.getByRole('button', { name: '下一帧', exact: true }).click()
    await expect(slider).toHaveValue('22')
    await full.click()
    await page.getByRole('button', { name: '退出全屏' }).click()
    await expect(full).toBeFocused()
    await expect(slider).toHaveValue('22')
    await expect(second).toHaveAttribute('aria-current', 'true')
  }
}
