import { test } from 'node:test'
import { chromium, type Browser } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { runStudioFlow, startStudioWebServices } from './support/cy-011-book-studio-flow.mts'

test(
  'CY-011 图书工作室页面全流程：选书页出稿、分步确认三套排版选一、可播放成片、改稿重绑失效旧审批与一键出片',
  { timeout: 480000 },
  async () => {
    const services = await startStudioWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const webOrigin = new URL(services.webBase).origin
      await blockExternal(page, webOrigin, blocked, services.allowedOrigins)
      try {
        await runStudioFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
