import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const webDir = resolve(root, 'apps/web')
const screenshotDir = resolve(root, '.scratch/delivery/evidence/ic-004')

export class PanoramaHarness {
  private readonly server: RunningProcess
  private readonly browser: Browser
  private readonly base: string

  private constructor(server: RunningProcess, browser: Browser, base: string) {
    this.server = server
    this.browser = browser
    this.base = base
  }

  static async start(): Promise<PanoramaHarness> {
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
      label: 'WebPanorama',
    })
    const browser = await chromium.launch({ headless: true })
    return new PanoramaHarness(started.running, browser, `http://127.0.0.1:${started.port}`)
  }

  async close(): Promise<void> {
    await this.browser.close().catch(() => undefined)
    await this.server.stop().catch(() => undefined)
  }

  pageUrl(): string {
    return `${this.base}/ic-004/panorama-lab`
  }

  fixturePath(name: string): string {
    return resolve(webDir, 'public/ic-004/fixtures', name)
  }

  screenshotPath(name: string): string {
    return resolve(screenshotDir, name)
  }

  async openPage(): Promise<{ context: BrowserContext; page: Page; blocked: string[] }> {
    const context = await this.browser.newContext({
      viewport: { width: 1280, height: 1100 },
      deviceScaleFactor: 1,
    })
    const blocked: string[] = []
    await context.route('**/*', (route) => {
      const url = route.request().url()
      if (url.startsWith(this.base) || url.startsWith('blob:') || url.startsWith('data:')) {
        return route.continue()
      }
      blocked.push(url)
      return route.abort('blockedbyclient')
    })
    await context.routeWebSocket(/^wss?:/i, async (socket) => {
      blocked.push(socket.url())
      await socket.close()
    })
    const page = await context.newPage()
    await page.goto(this.pageUrl(), { waitUntil: 'domcontentloaded' })
    return { context, page, blocked }
  }
}

export async function attr(page: Page, testId: string, name: string): Promise<string> {
  const value = await page.getByTestId(testId).getAttribute(`data-${name}`)
  return value ?? ''
}

export async function text(page: Page, testId: string): Promise<string> {
  const value = await page.getByTestId(testId).textContent()
  return (value ?? '').trim()
}

export async function waitAttr(
  page: Page,
  testId: string,
  name: string,
  expected: string,
  timeout = 20000,
): Promise<void> {
  await page.waitForFunction(
    ([id, key, value]) =>
      document.querySelector(`[data-testid="${id}"]`)?.getAttribute(`data-${key}`) === value,
    [testId, name, expected] as const,
    { timeout },
  )
}

export async function waitView(
  page: Page,
  yaw: number,
  pitch: number,
  fov: number,
  timeout = 20000,
): Promise<void> {
  await page.waitForFunction(
    ([expectedYaw, expectedPitch, expectedFov]) => {
      const panel = document.querySelector('[data-testid="panorama-panel"]')
      return (
        panel?.getAttribute('data-hydrated') === 'true' &&
        panel.getAttribute('data-yaw') === String(expectedYaw) &&
        panel.getAttribute('data-pitch') === String(expectedPitch) &&
        panel.getAttribute('data-fov') === String(expectedFov)
      )
    },
    [yaw, pitch, fov] as const,
    { timeout },
  )
}

export async function waitCenterPixel(
  page: Page,
  expected: readonly number[],
  timeout = 20000,
): Promise<void> {
  await page.waitForFunction(
    ([rgb]) => {
      const canvas = document.querySelector('[data-testid="panorama-canvas"]') as HTMLCanvasElement | null
      if (canvas === null) return false
      const context = canvas.getContext('2d')
      if (context === null) return false
      const data = context.getImageData(
        Math.floor(canvas.width / 2),
        Math.floor(canvas.height / 2),
        1,
        1,
      ).data
      return rgb.every((value, index) => data[index] === value)
    },
    [expected] as const,
    { timeout },
  )
}

export async function storageRaw(page: Page, sourceKey: string): Promise<string | null> {
  return page.evaluate((key) => window.localStorage.getItem(`optisensus:ic-004:panorama:${key}`), sourceKey)
}

export async function waitMessage(
  page: Page,
  testId: string,
  state: string,
  part: string,
  timeout = 20000,
): Promise<void> {
  await page.waitForFunction(
    ([id, expectedState, needle]) => {
      const element = document.querySelector(`[data-testid="${id}"]`)
      return (
        element?.getAttribute('data-state') === expectedState && (element.textContent ?? '').includes(needle)
      )
    },
    [testId, state, part] as const,
    { timeout },
  )
}
