import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const webDir = resolve(root, 'apps/web')
const screenshotDir = resolve(webDir, 'test-artifacts/frame-02')

export class PreviewHarness {
  private readonly server: RunningProcess
  private readonly browser: Browser
  private readonly base: string

  private constructor(server: RunningProcess, browser: Browser, base: string) {
    this.server = server
    this.browser = browser
    this.base = base
  }

  static async start(): Promise<PreviewHarness> {
    await mkdir(screenshotDir, { recursive: true })
    const started = await startOnFreePort({
      args: [resolve(webDir, 'scripts/start.mts')],
      cwd: webDir,
      env: (port) => ({
        ...process.env,
        NODE_ENV: 'production',
        OPTISENSUS_WEB_HOST: '127.0.0.1',
        OPTISENSUS_WEB_PORT: String(port),
      }),
      health: (port) => `http://127.0.0.1:${port}/api/health`,
      label: 'Web',
    })
    const browser = await chromium.launch({ headless: true })
    return new PreviewHarness(started.running, browser, `http://127.0.0.1:${started.port}`)
  }

  async close(): Promise<void> {
    await this.browser.close().catch(() => undefined)
    await this.server.stop().catch(() => undefined)
  }

  previewUrl(scenario?: string): string {
    const suffix = scenario === undefined ? '' : `?scenario=${encodeURIComponent(scenario)}`
    return `${this.base}/cy-007/frame-player/preview${suffix}`
  }

  screenshotPath(name: string): string {
    return resolve(screenshotDir, name)
  }

  async openPreview(): Promise<{ context: BrowserContext; page: Page; blocked: string[] }> {
    const context = await this.browser.newContext({ viewport: { width: 1180, height: 900 } })
    const blocked: string[] = []
    await context.route('**/*', (route) => {
      const origin = new URL(route.request().url()).origin
      if (origin === this.base) return route.continue()
      blocked.push(route.request().url())
      return route.abort('blockedbyclient')
    })
    await context.routeWebSocket(/^wss?:/i, async (socket) => {
      blocked.push(socket.url())
      await socket.close()
    })
    const page = await context.newPage()
    return { context, page, blocked }
  }
}

export async function text(page: Page, testId: string): Promise<string> {
  const value = await page.getByTestId(testId).textContent()
  return (value ?? '').trim()
}

export async function waitState(page: Page, testId: string, state: string, timeout = 15000): Promise<void> {
  await page.waitForFunction(
    ([id, expected]) =>
      document.querySelector(`[data-testid="${id}"]`)?.getAttribute('data-state') === expected,
    [testId, state] as const,
    { timeout },
  )
}

export async function waitText(page: Page, testId: string, part: string, timeout = 15000): Promise<void> {
  await page.waitForFunction(
    ([id, needle]) => (document.querySelector(`[data-testid="${id}"]`)?.textContent ?? '').includes(needle),
    [testId, part] as const,
    { timeout },
  )
}

export async function waitRegexText(
  page: Page,
  testId: string,
  pattern: string,
  timeout = 15000,
): Promise<void> {
  await page.waitForFunction(
    ([id, source]) =>
      new RegExp(source).test(document.querySelector(`[data-testid="${id}"]`)?.textContent ?? ''),
    [testId, pattern] as const,
    { timeout },
  )
}

export async function waitVersion(page: Page, versionId: string): Promise<void> {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('[data-testid="frame-player"]')?.getAttribute('data-version-id') === expected,
    versionId,
    { timeout: 15000 },
  )
}

export async function setSlider(page: Page, value: string): Promise<void> {
  await page.getByTestId('seek-slider').evaluate((element, next) => {
    const input = element as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.bind(input)
    setter?.(next)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
}

export async function waitPositionFrame(page: Page, frameIndex: number): Promise<void> {
  await page.waitForFunction(
    (needle) =>
      (document.querySelector('[data-testid="frame-position"]')?.textContent ?? '').includes(needle),
    `帧 #${frameIndex} `,
    { timeout: 15000 },
  )
  await waitState(page, 'frame-status', 'ready')
}

export async function waitSettledState(page: Page, timeout = 15000): Promise<string> {
  await page.waitForFunction(
    () => {
      const state = document.querySelector('[data-testid="frame-status"]')?.getAttribute('data-state')
      return state === 'ready' || state === 'blocked'
    },
    undefined,
    { timeout },
  )
  return (await page.getByTestId('frame-status').getAttribute('data-state')) ?? ''
}

export async function installBitmapHold(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const holder = window as unknown as {
      createImageBitmap: typeof createImageBitmap
      __holdVideoBitmaps: boolean
      __pendingBitmaps: { release: () => Promise<void> }[]
    }
    const original = holder.createImageBitmap?.bind(window)
    if (typeof original !== 'function') return
    holder.__holdVideoBitmaps = false
    holder.__pendingBitmaps = []
    holder.createImageBitmap = function (
      source: ImageBitmapSource,
      options?: ImageBitmapOptions,
    ): Promise<ImageBitmap> {
      if (holder.__holdVideoBitmaps && source instanceof HTMLVideoElement) {
        const snapshot = original(source, options)
        return new Promise<ImageBitmap>((resolve, reject) => {
          holder.__pendingBitmaps.push({ release: () => snapshot.then(resolve, reject) })
        })
      }
      return original(source, options)
    } as typeof createImageBitmap
  })
}

export async function installPixelFault(context: BrowserContext, mode: 'gray' | 'reject'): Promise<void> {
  await context.addInitScript((faultMode) => {
    const holder = window as unknown as {
      createImageBitmap: typeof createImageBitmap
      __pixelFault: string
    }
    const original = holder.createImageBitmap?.bind(window)
    if (typeof original !== 'function') return
    holder.__pixelFault = faultMode
    holder.createImageBitmap = function (
      source: ImageBitmapSource,
      options?: ImageBitmapOptions,
    ): Promise<ImageBitmap> {
      if (source instanceof HTMLVideoElement) {
        if (holder.__pixelFault === 'reject') {
          return Promise.reject(new Error('测试故障注入：解码失败'))
        }
        if (holder.__pixelFault === 'gray') {
          const canvas = document.createElement('canvas')
          canvas.width = 320
          canvas.height = 180
          const context = canvas.getContext('2d')
          if (context === null) return Promise.reject(new Error('测试故障注入：无画布'))
          context.fillStyle = 'rgb(128, 128, 128)'
          context.fillRect(0, 0, canvas.width, canvas.height)
          return original(canvas, options)
        }
      }
      return original(source, options)
    } as typeof createImageBitmap
  }, mode)
}

// 固定冷启动时序。只插入迟到的首帧，定位后的回调和像素仍来自浏览器。
export async function installLateFirstFrame(
  context: BrowserContext,
  delivery: 'normal' | 'first-only' = 'normal',
): Promise<void> {
  await context.addInitScript((mode) => {
    const prototype = HTMLVideoElement.prototype
    const request = Object.getOwnPropertyDescriptor(prototype, 'requestVideoFrameCallback')
    const clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')
    if (!request || !clock?.set) throw new Error('无法控制视频首帧时序')
    let pending: { handle: number; callback: VideoFrameRequestCallback } | undefined
    Object.defineProperty(prototype, 'requestVideoFrameCallback', {
      configurable: true,
      value(this: HTMLVideoElement, callback: VideoFrameRequestCallback) {
        Object.defineProperty(prototype, 'requestVideoFrameCallback', request)
        const handle = this.requestVideoFrameCallback(callback)
        pending = { handle, callback }
        return handle
      },
    })
    Object.defineProperty(prototype, 'currentTime', {
      ...clock,
      set(this: HTMLVideoElement, seconds: number) {
        clock.set?.call(this, seconds)
        if (!pending || !this.seeking) return
        Object.defineProperty(prototype, 'currentTime', clock)
        this.cancelVideoFrameCallback(pending.handle)
        if (mode === 'first-only') {
          const next = this.requestVideoFrameCallback.bind(this)
          this.requestVideoFrameCallback = () => next(() => undefined)
        }
        const now = performance.now()
        pending.callback(now, {
          mediaTime: 0,
          presentedFrames: 1,
          presentationTime: now,
          expectedDisplayTime: now,
          width: this.videoWidth,
          height: this.videoHeight,
        })
        this.dataset.lateFrame = '0'
      },
    })
  }, delivery)
}
