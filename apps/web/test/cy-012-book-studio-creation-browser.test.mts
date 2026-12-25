import { test } from 'node:test'
import { chromium, type Browser } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { runCreationFlow } from './support/cy-012-book-studio-creation-flow.mts'
import { startStudioWebServices } from './support/cy-011-book-studio-flow.mts'

test(
  'CY-012 图书创作模式页面全流程：五种模式、1～30 款风格、历史片延续、自由创作确认与沙箱阻断及批量创作',
  { timeout: 600000 },
  async () => {
    const services = await startStudioWebServices({ free: true })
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
        await runCreationFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
