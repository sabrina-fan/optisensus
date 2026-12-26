import type { Browser, Page, Route } from '@playwright/test'
import type { WindowsEngine } from './qa-windows-browser-driver.mts'
import { bounded, withBrowserPipe } from './qa-windows-browser-ssh.mts'

type WindowsStep =
  | '登录'
  | '续编与重载'
  | '截图'
  | '打开预览'
  | '生成预览'
  | '核对原片'
  | '播放'
  | '清理预览'
  | '外联检查'

export type WindowsCheck = {
  setup: WindowsPageSetup
  step: (name: WindowsStep, position?: number) => void
}

export type WindowsPageSetup = (page: Page, blocked: string[]) => Promise<void>

export function windowsPageSetup(origins: readonly string[]): WindowsPageSetup {
  if (!origins.length) throw new Error('缺少回环服务来源')
  const allowed = new Set(
    origins.map((origin) => {
      const port = /^https?:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/?$/u.exec(origin)?.[1]
      if (!port || Number(port) > 65535) throw new Error('无效的回环服务来源')
      return new URL(origin).origin
    }),
  )
  return async (page, blocked) => {
    const deny = async (route: Route) => {
      blocked.push('HTTP')
      await route.abort('blockedbyclient').catch(() => undefined)
    }
    // 新窗口首个请求可能绕过 page.route，默认拒绝整个上下文的未接管请求。
    await page.context().route('**/*', deny)
    await page.context().routeWebSocket(/^wss?:/iu, async (socket) => {
      blocked.push('WebSocket')
      await socket.close()
    })
    await page.route('**/*', async (route) => {
      try {
        const request = route.request()
        const url = new URL(request.url())
        if (!allowed.has(url.origin) || url.username || url.password || !/^https?:$/u.test(url.protocol)) {
          return deny(route)
        }
        // 默认 headers() 会省略 Cookie。使用原始请求头保留会话和视频 Range。
        const headers = await request.allHeaders()
        const response = await route.fetch({ headers, maxRedirects: 0 })
        try {
          if (response.status() >= 300 && response.status() < 400 && response.status() !== 304) {
            return deny(route)
          }
          await route.fulfill({ response })
        } finally {
          await response.dispose()
        }
      } catch {
        await deny(route)
      }
    })
  }
}

export async function withWindowsBrowser<T>(
  engine: WindowsEngine,
  origins: readonly string[],
  run: (browser: Browser, check: WindowsCheck) => Promise<T>,
): Promise<T> {
  const setup = windowsPageSetup(origins)
  if (engine !== 'chrome' && engine !== 'edge') throw new Error('未知的 Windows 浏览器')
  const { chromium } = await import('@playwright/test')
  let stage = '连接 CDP'
  try {
    return await withBrowserPipe(engine, async (transport) => {
      const browser = await chromium.connectOverCDP(transport, { timeout: 25000 })
      try {
        stage = '执行验收'
        const check: WindowsCheck = {
          setup,
          step(name, position) {
            stage = position === undefined ? name : `工程 ${position} ${name}`
          },
        }
        const result = await bounded(run(browser, check), 90000)
        stage = '清理会话'
        return result
      } finally {
        await bounded(browser.close(), 5000)
      }
    })
  } catch {
    // Playwright 异常可能带有表单输入、完整请求或页面正文。仅报告固定阶段和序号。
    throw new Error(`Windows ${engine} ${stage}失败`)
  }
}
