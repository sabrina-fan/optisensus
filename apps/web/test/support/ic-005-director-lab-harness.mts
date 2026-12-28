import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { directorServices, owner, create, type Owner } from './ic-005-services.mts'
import type { WebServices } from './identity-web-services.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))

const screenshotDir = resolve(root, '.cache/ic-glb/lab')

export class DirectorLabHarness {
  private readonly server: WebServices
  private readonly browser: Browser
  private readonly base: string

  private readonly user: Owner
  private readonly canvas: string
  private constructor(server: WebServices, browser: Browser, user: Owner, canvas: string) {
    this.user = user
    this.canvas = canvas
    this.server = server
    this.browser = browser
    this.base = server.webBase
  }

  static async start(): Promise<DirectorLabHarness> {
    await mkdir(screenshotDir, { recursive: true })
    const server = await directorServices()
    try {
      const user = await owner(server.apiBase, 'lab')
      const canvas = await create(user, '取景', false)
      const browser = await chromium.launch({
        headless: true,
        args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
      })
      return new DirectorLabHarness(server, browser, user, canvas.id)
    } catch (err) {
      await server.close()
      throw err
    }
  }

  async close(): Promise<void> {
    await this.browser.close().catch(() => undefined)
    await this.server.close().catch(() => undefined)
  }

  pageUrl(): string {
    return `${this.base}/ic-005/director-lab?workspaceId=${this.user.workspace}&canvasId=${this.canvas}`
  }

  screenshotPath(name: string): string {
    return resolve(screenshotDir, name)
  }

  async openPage(): Promise<{ context: BrowserContext; page: Page; blocked: string[] }> {
    const context = await this.browser.newContext({ viewport: { width: 1440, height: 1000 } })
    const cookie = this.user.headers.Cookie
    const index = cookie.indexOf('=')
    await context.addCookies([
      { url: this.base, name: cookie.slice(0, index), value: cookie.slice(index + 1) },
    ])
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
  attrName: string,
  expected: string,
  timeout = 20000,
): Promise<void> {
  await page.waitForFunction(
    ([id, name, value]) =>
      document.querySelector(`[data-testid="${id}"]`)?.getAttribute(`data-${name}`) === value,
    [testId, attrName, expected] as const,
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
