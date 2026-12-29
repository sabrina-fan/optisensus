import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startOnFreePort, type RunningProcess } from '../../../tools/dev/services-harness.mts'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const webDir = resolve(root, 'apps/web')
const shotPhase = process.env.LABS_FOUNDATION_SHOT_PHASE ?? 'after'
const shotDir = resolve(root, '.cache/labs-foundation-1229', shotPhase)
const CANVAS_STORAGE_KEY = 'optisensus.ic-002.canvas-lab.v1'
const VIEWPORTS = [
  [1440, 900],
  [820, 900],
  [390, 844],
] as const
const THEMES = ['light', 'dark'] as const

let server: RunningProcess
let base: string

type RequestRecord = { method: string; url: string }
type OpenRouteOptions = { prepare?: (context: BrowserContext) => Promise<void> }

function shotPath(name: string): string {
  return resolve(shotDir, name)
}

function sideEffectRequests(requests: readonly RequestRecord[], start: number): RequestRecord[] {
  return requests.slice(start).filter((request) => {
    if (request.method !== 'GET') return true
    try {
      return new URL(request.url).pathname.startsWith('/api/')
    } catch {
      return true
    }
  })
}

async function installClipboard(context: BrowserContext, mode: 'delayed' | 'retry'): Promise<void> {
  await context.addInitScript((clipboardMode) => {
    const testWindow = window as Window & { __canvasClipboardReads?: number }
    testWindow.__canvasClipboardReads = 0
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: () => {
          const reads = (testWindow.__canvasClipboardReads ?? 0) + 1
          testWindow.__canvasClipboardReads = reads
          if (clipboardMode === 'retry' && reads === 1) {
            return Promise.reject(new DOMException('Permission denied by test harness', 'NotAllowedError'))
          }
          if (clipboardMode === 'retry') {
            return Promise.resolve('重试成功第一行\n重试成功第二行')
          }
          return new Promise<string>((resolveText) => {
            setTimeout(() => resolveText('第一行并发读取\n第二行并发读取'), 250)
          })
        },
      },
    })
  }, mode)
}

test.beforeAll(async () => {
  await mkdir(shotDir, { recursive: true })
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
  server = started.running
  base = `http://127.0.0.1:${started.port}`
})

test.afterAll(async () => {
  await server?.stop().catch(() => undefined)
})

async function openRoute(
  browser: Browser,
  options: OpenRouteOptions = {},
): Promise<{ page: Page; blocked: string[]; requests: RequestRecord[]; pageErrors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const blocked: string[] = []
  const requests: RequestRecord[] = []
  const pageErrors: string[] = []
  await context.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith(base) || url.startsWith('blob:') || url.startsWith('data:')) {
      return route.continue()
    }
    blocked.push(url)
    return route.abort('blockedbyclient')
  })
  await context.routeWebSocket(/^wss?:/iu, async (socket) => {
    blocked.push(socket.url())
    await socket.close()
  })
  await options.prepare?.(context)
  const page = await context.newPage()
  page.on('request', (request) => requests.push({ method: request.method(), url: request.url() }))
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.goto(`${base}/ic-002/canvas-lab`, { waitUntil: 'domcontentloaded' })
  return { page, blocked, requests, pageErrors }
}

async function settlePage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo(0, 0)
    await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame))
  })
}

test('画布实验室：连续点击读取剪贴板只发起一次读取并只插入一次', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser, {
    prepare: (context) => installClipboard(context, 'delayed'),
  })
  try {
    await expect(page.getByTestId('canvas-lab')).toHaveAttribute('data-ready', 'true')
    const start = requests.length
    const paste = page.getByTestId('paste-clipboard')
    await paste.dblclick()
    await expect(paste).toHaveAttribute('aria-busy', 'true')
    await expect(paste).toHaveAttribute('aria-disabled', 'true')
    await expect
      .poll(() =>
        page.evaluate(() => (window as Window & { __canvasClipboardReads?: number }).__canvasClipboardReads),
      )
      .toBe(1)
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '6')
    await expect(paste).toHaveAttribute('aria-busy', 'false')
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('画布实验室：剪贴板拒绝后重试只产生一次有效写入', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser, {
    prepare: (context) => installClipboard(context, 'retry'),
  })
  try {
    await expect(page.getByTestId('canvas-lab')).toHaveAttribute('data-ready', 'true')
    const start = requests.length
    await page.getByTestId('paste-clipboard').click()
    await expect(page.getByTestId('canvas-clipboard-status')).toHaveAttribute('data-state', 'error')
    await expect(page.getByTestId('canvas-clipboard-status')).toContainText('拒绝')
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '5')

    await page.getByTestId('paste-clipboard').click()
    await expect(page.getByTestId('canvas-clipboard-status')).toHaveAttribute('data-state', 'ok')
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '6')
    await expect
      .poll(() =>
        page.evaluate(() => (window as Window & { __canvasClipboardReads?: number }).__canvasClipboardReads),
      )
      .toBe(2)
    await page.screenshot({ path: shotPath('canvas-clipboard-retry.png'), fullPage: true })
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('画布实验室：重置会取消迟到剪贴板结果，不把旧读取写回新画布', async ({ browser }) => {
  const { page, blocked } = await openRoute(browser, {
    prepare: (context) => installClipboard(context, 'delayed'),
  })
  try {
    await expect(page.getByTestId('canvas-lab')).toHaveAttribute('data-ready', 'true')
    await page.getByTestId('paste-clipboard').click()
    await expect(page.getByTestId('paste-clipboard')).toHaveAttribute('aria-busy', 'true')
    await page.getByTestId('reset-button').click()
    await page.waitForTimeout(350)
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '5')
    await expect(page.getByTestId('canvas-status')).toContainText('已重置为初始 5 节点示例')
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('画布实验室：损坏的本地草稿可恢复且再次打开仍保持可用初始画布', async ({ browser }) => {
  const { page, blocked, pageErrors } = await openRoute(browser, {
    prepare: async (context) => {
      await context.addInitScript((key) => {
        window.localStorage.setItem(key, '{broken-json')
      }, CANVAS_STORAGE_KEY)
    },
  })
  try {
    await expect(page.getByTestId('canvas-lab')).toHaveAttribute('data-ready', 'true')
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '5')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('canvas-lab')).toHaveAttribute('data-ready', 'true')
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '5')
    expect(pageErrors).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('画布实验室：快捷键面板、取消选择与工具切换保持键盘焦点', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser)
  try {
    await expect(page.getByTestId('canvas-lab')).toHaveAttribute('data-ready', 'true')
    const start = requests.length
    const shortcuts = page.getByTestId('shortcuts-toggle')
    await shortcuts.focus()
    await shortcuts.press('Enter')
    await expect(page.getByTestId('shortcuts-panel')).toBeVisible()
    await expect(shortcuts).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('shortcuts-panel')).toHaveCount(0)
    await expect(shortcuts).toBeFocused()

    const pan = page.getByTestId('tool-pan')
    await pan.focus()
    await pan.press('Enter')
    await expect(page.getByTestId('canvas-surface')).toHaveAttribute('data-tool', 'pan')
    await expect(pan).toBeFocused()
    await page.keyboard.press('Control+a')
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-selected', '5')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-selected', '0')
    await expect(pan).toBeFocused()
    await page.screenshot({ path: shotPath('canvas-keyboard-focus.png'), fullPage: true })
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})

test('画布正式入口：390/820/1440 明暗主题保持状态、焦点与可见布局', async ({ browser }) => {
  const { page, blocked, requests } = await openRoute(browser)
  try {
    await expect(page.getByTestId('canvas-lab')).toHaveAttribute('data-ready', 'true')
    const pan = page.getByTestId('tool-pan')
    await pan.focus()
    await pan.press('Enter')
    await page.getByTestId('zoom-in').click()
    await page.getByTestId('zoom-reset').click()
    await pan.focus()
    const start = requests.length
    for (const [width, height] of VIEWPORTS) {
      await page.setViewportSize({ width, height })
      for (const colorScheme of THEMES) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await settlePage(page)
        await expect(pan).toBeFocused()
        await expect(page.getByTestId('canvas-surface')).toHaveAttribute('data-tool', 'pan')
        await expect(page.getByTestId('canvas-summary')).toHaveAttribute('data-nodes', '5')
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await page.screenshot({
          path: shotPath(`canvas-${width}-${colorScheme}.png`),
          fullPage: true,
          animations: 'disabled',
        })
      }
    }
    expect(sideEffectRequests(requests, start)).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await page.context().close()
  }
})
