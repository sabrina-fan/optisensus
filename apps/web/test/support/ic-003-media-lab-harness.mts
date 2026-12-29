import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const webDir = resolve(root, 'apps/web')
const screenshotDir = resolve(root, '.scratch/delivery/evidence/ic-003')

export class MediaLabHarness {
  private readonly server: RunningProcess
  private readonly browser: Browser
  private readonly base: string

  private constructor(server: RunningProcess, browser: Browser, base: string) {
    this.server = server
    this.browser = browser
    this.base = base
  }

  static async start(): Promise<MediaLabHarness> {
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
    const browser = await chromium.launch({
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    return new MediaLabHarness(started.running, browser, `http://127.0.0.1:${started.port}`)
  }

  async close(): Promise<void> {
    await this.browser.close().catch(() => undefined)
    await this.server.stop().catch(() => undefined)
  }

  pageUrl(): string {
    return `${this.base}/ic-003/media-lab`
  }

  screenshotPath(name: string): string {
    return resolve(screenshotDir, name)
  }

  async openPage(): Promise<{ context: BrowserContext; page: Page; blocked: string[] }> {
    const context = await this.browser.newContext({ viewport: { width: 1280, height: 1000 } })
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

export async function text(page: Page, testId: string): Promise<string> {
  const value = await page.getByTestId(testId).textContent()
  return (value ?? '').trim()
}

export async function attr(page: Page, testId: string, name: string): Promise<string> {
  const value = await page.getByTestId(testId).getAttribute(`data-${name}`)
  return value ?? ''
}

export async function waitAttr(
  page: Page,
  testId: string,
  attr: string,
  expected: string,
  timeout = 20000,
): Promise<void> {
  await page.waitForFunction(
    ([id, name, value]) =>
      document.querySelector(`[data-testid="${id}"]`)?.getAttribute(`data-${name}`) === value,
    [testId, attr, expected] as const,
    { timeout },
  )
}

export async function waitText(page: Page, testId: string, part: string, timeout = 20000): Promise<void> {
  await page.waitForFunction(
    ([id, needle]) => (document.querySelector(`[data-testid="${id}"]`)?.textContent ?? '').includes(needle),
    [testId, part] as const,
    { timeout },
  )
}

export type LabMode = 'graph' | 'waveform' | 'mask' | 'audio' | 'video' | 'timing'

export async function switchMode(page: Page, mode: LabMode): Promise<void> {
  await page.waitForFunction(
    () => document.querySelector('[data-testid="media-lab"]')?.getAttribute('data-ready') === 'true',
  )
  await page.getByTestId(`media-mode-${mode}`).click()
  await page.getByTestId(`media-panel-${mode}`).waitFor({ state: 'visible' })
}

export async function dragBy(page: Page, handleTestId: string, dx: number, dy = 0): Promise<void> {
  const handle = page.getByTestId(handleTestId)
  const box = await handle.boundingBox()
  if (!box) throw new Error(`找不到拖拽把手：${handleTestId}`)
  const startX = box.x + box.width / 2
  const startY = box.y + box.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + dx, startY + dy, { steps: 8 })
  await page.mouse.up()
}
