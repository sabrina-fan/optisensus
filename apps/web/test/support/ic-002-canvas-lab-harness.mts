import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const webDir = resolve(root, 'apps/web')
const screenshotDir = resolve(root, '.scratch/delivery/evidence/ic-002')

export type OpenPageOptions = { clipboardDenied?: boolean; clipboardReadText?: string }

export type SyntheticPasteFile = { name: string; mimeType: string; bytes: number[] }

const denyClipboardScript = `(() => {
  const deny = () => Promise.reject(new DOMException('Permission denied by test harness', 'NotAllowedError'))
  const clipboard = { read: deny, readText: deny, write: deny, writeText: deny }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
})()`

function clipboardReadTextScript(text: string): string {
  return `(() => {
    const value = ${JSON.stringify(text)}
    const item = {
      types: ['text/plain'],
      getType: async (type) => new Blob([value], { type }),
    }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        read: async () => [item],
        readText: async () => value,
        write: async () => undefined,
        writeText: async () => undefined,
      },
    })
  })()`
}

export class CanvasLabHarness {
  private readonly server: RunningProcess
  private readonly browser: Browser
  private readonly base: string

  private constructor(server: RunningProcess, browser: Browser, base: string) {
    this.server = server
    this.browser = browser
    this.base = base
  }

  static async start(): Promise<CanvasLabHarness> {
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
    return new CanvasLabHarness(started.running, browser, `http://127.0.0.1:${started.port}`)
  }

  async close(): Promise<void> {
    await this.browser.close().catch(() => undefined)
    await this.server.stop().catch(() => undefined)
  }

  pageUrl(): string {
    return `${this.base}/ic-002/canvas-lab`
  }

  screenshotPath(name: string): string {
    return resolve(screenshotDir, name)
  }

  async openPage(
    options: OpenPageOptions = {},
  ): Promise<{ context: BrowserContext; page: Page; blocked: string[] }> {
    const context = await this.browser.newContext({ viewport: { width: 1280, height: 1000 } })
    if (options.clipboardDenied === true) {
      await context.addInitScript(denyClipboardScript)
    } else if (options.clipboardReadText !== undefined) {
      await context.addInitScript(clipboardReadTextScript(options.clipboardReadText))
    }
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

export async function attrOf(page: Page, selector: string, name: string): Promise<string> {
  const value = await page.locator(selector).getAttribute(`data-${name}`)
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

export async function waitCanvasReady(page: Page): Promise<void> {
  await page.getByTestId('canvas-lab').waitFor({ timeout: 30000 })
  await waitAttr(page, 'canvas-lab', 'ready', 'true', 30000)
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

export async function surfacePoint(
  page: Page,
  world: { x: number; y: number },
  viewport: { x: number; y: number; k: number } = { x: 0, y: 0, k: 1 },
): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId('canvas-surface').boundingBox()
  if (!box) throw new Error('找不到画布舞台')
  return { x: box.x + viewport.x + world.x * viewport.k, y: box.y + viewport.y + world.y * viewport.k }
}

export async function dragMouse(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  during?: () => Promise<void>,
): Promise<void> {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
  if (during !== undefined) {
    await during()
  }
  await page.mouse.up()
}

export async function dispatchPaste(
  page: Page,
  payload: { text?: string; files?: readonly SyntheticPasteFile[] },
): Promise<void> {
  await page.evaluate(
    ({ text, files }) => {
      const data = new DataTransfer()
      if (text !== undefined) {
        data.setData('text/plain', text)
      }
      for (const file of files ?? []) {
        data.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: file.mimeType }))
      }
      const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
      window.dispatchEvent(event)
    },
    payload as { text?: string; files?: readonly SyntheticPasteFile[] },
  )
}
