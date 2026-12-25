import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { analyzeReferenceVideo, runInvalidIntervalChecks } from './support/cy-005-reference-analysis-flow.mts'
import { runLayoutFlow } from './support/cy-005-reference-layout-flow.mts'
import { openReference } from './support/cy-005-reference-page.mts'
import {
  createAndActivateNewSourceProposal,
  editAndActivateModelProposal,
  generateModelProposal,
  switchReferenceAndAssertStale,
} from './support/cy-005-reference-proposal-flow.mts'
import {
  startReferenceWebServices,
  type ReferenceWebServices,
} from './support/cy-005-reference-web-services.mts'

async function runReferenceFlow(
  page: Page,
  services: ReferenceWebServices,
  blocked: string[],
): Promise<void> {
  await openReference(page, services)
  await runLayoutFlow(page, services)
  await runInvalidIntervalChecks(page, services)
  await analyzeReferenceVideo(page, services)
  const snapshot = await generateModelProposal(page, services)
  await editAndActivateModelProposal(page, services, snapshot)
  await switchReferenceAndAssertStale(page, services, snapshot)
  await createAndActivateNewSourceProposal(page, services, snapshot)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('reference-error')).toHaveCount(0)
  await expect(page.getByTestId('reference-load-error')).toHaveCount(0)
  await expect(page.getByTestId('reference-loading')).toHaveCount(0)
}

test(
  'CY-005 参考片研究：无参考排版、指定区间关键帧、模型提案编辑追溯与换片隔离',
  { timeout: 300000 },
  async () => {
    const services = await startReferenceWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({ headless: true })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [new URL(services.platform.url).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await runReferenceFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
