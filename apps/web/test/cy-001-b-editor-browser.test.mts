import { test } from 'node:test'
import { chromium, type Browser } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startPauseWebServices } from './support/editor-pause-web-services.mts'
import { runPauseTrimBrowserFlow } from './support/cy-001-b-editor-pause-flow.mts'

test(
  'CY-001-B 工程停顿剪辑：默认关闭全片、复核确认、关闭恢复、不确定不吞字与旧修订导出',
  { timeout: 480000 },
  async () => {
    const services = await startPauseWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [
        new URL(services.webBase).origin,
        new URL(services.platform.url).origin,
        new URL(services.simulator.url).origin,
        new URL(services.modelsSimulator.url).origin,
      ]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await runPauseTrimBrowserFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
