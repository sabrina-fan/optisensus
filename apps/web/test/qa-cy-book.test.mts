import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Browser, type Page } from '@playwright/test'
import { chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { writeQaReport } from './support/qa-cy-evidence.mts'
import { runQaBookAcceptance } from './support/qa-cy-book-scenario.mts'
import { startQaCyServices, type QaCyServices } from './support/qa-cy-web-services.mts'

async function withPage(
  services: QaCyServices,
  run: (page: Page, blocked: string[]) => Promise<Record<string, unknown>>,
  reportName: string,
): Promise<void> {
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: chromiumPathForTests(),
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
    const page = await context.newPage()
    const blocked: string[] = []
    await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
    let result: Record<string, unknown>
    try {
      result = await run(page, blocked)
    } finally {
      await context.close()
    }
    assert.deepEqual(blocked, [], '浏览器不得访问本机模拟服务之外的地址')
    await writeQaReport(reportName, {
      environment: {
        platform: process.platform,
        node: process.version,
        api: services.apiBase,
        web: services.webBase,
        storage: 'assets-platform-stub 内存 HTTP 桩（非真实 COS）',
        modelSimulator: 'MP-005 本地模拟模型（非真实供应商）',
      },
      ...result,
      blocked,
    })
  } finally {
    await browser?.close().catch(() => undefined)
  }
}

test(
  'QA-CY 图书全链路：分步审批/改稿失效/完整配音/工程包、自由创作无外账号、批量补交与跨机继续编辑',
  { timeout: 1500000 },
  async () => {
    const services = await startQaCyServices('QA-CY 图书全链路')
    try {
      await withPage(
        services,
        async (page, blocked) => {
          const result = await runQaBookAcceptance(page, services)
          return { ...result, blocked }
        },
        'book-report.json',
      )
    } finally {
      await services.close()
    }
  },
)
