import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Browser, type Page } from '@playwright/test'
import { chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { writeQaReport } from './support/qa-cy-evidence.mts'
import { runQaTalkChain } from './support/qa-cy-talk-flow.mts'
import { startQaCyServices, type QaCyServices } from './support/qa-cy-web-services.mts'

async function runTalk(services: QaCyServices, page: Page, blocked: string[]): Promise<void> {
  const result = await runQaTalkChain(page, services)
  assert.deepEqual(blocked, [], '浏览器不得访问本机模拟服务之外的地址')
  await writeQaReport('talk-report.json', {
    environment: {
      platform: process.platform,
      node: process.version,
      api: services.apiBase,
      web: services.webBase,
      storage: 'assets-platform-stub 内存 HTTP 桩（非真实 COS）',
      speechModel: 'MP-005 本地语音模拟器（非真实供应商）',
    },
    ...result,
    blocked,
  })
}

test(
  'QA-CY 口播全链路：真实合成原片配稿、重开、双轮工程修订、导出下载与工程重开',
  { timeout: 900000 },
  async () => {
    const services = await startQaCyServices('QA-CY 口播全链路')
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        executablePath: chromiumPathForTests(),
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
      try {
        await runTalk(services, page, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
