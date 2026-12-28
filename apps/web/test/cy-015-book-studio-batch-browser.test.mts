import { freeModelCost } from './support/studio-free-seed.mts'
import { test } from 'node:test'
import { chromium, type Browser } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { runBatchFlow } from './support/cy-015-book-studio-batch-flow.mts'
import { startStudioWebServices } from './support/cy-011-book-studio-flow.mts'

test(
  'CY-015 图书批量配对、风格轮换、单条补交与五种模式批量离线浏览器全流程',
  { timeout: 900000 },
  async () => {
    const services = await startStudioWebServices({ free: freeModelCost() })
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
        await runBatchFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
