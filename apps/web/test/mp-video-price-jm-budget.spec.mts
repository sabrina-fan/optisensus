import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import {
  createGenerationTaskViaApi,
  WEB_GEN_PROFILE,
  WEB_GEN_SEGMENT_1,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  openGenerationTask,
  ownerApi,
  generationPath,
  getTaskViaApi,
  getBudgetViaApi,
} from './support/jm-010-generation-web-flow.mts'
import type { Bill } from './support/jm-cny-gateway.mts'

test('MP-VIDEO-PRICE JM 缺账户和账户余额不足均不能按未知价送单', async ({ page }) => {
  const bill: Bill = { submitted: [], confirmed: false, priceVersion: 'jm-web-v1', unknown: true }
  const blocked: string[] = []
  const services = await startNarrationWebServices({
    screenshotDir: test.info().outputPath('jm'),
    label: 'MP-VIDEO-PRICE JM 账户',
    bill,
    batch: 'jmfund',
    media: true,
  })
  try {
    seedGenerationWebProfiles(services)
    const id = await createGenerationTaskViaApi(services, {
      name: '预算拒绝',
      profileKey: WEB_GEN_PROFILE,
      budgetCny: '100',
      segments: [{ text: WEB_GEN_SEGMENT_1, duration: 5 }],
    })
    await blockExternal(page, services.webBase, blocked, [services.assetsBase])
    await loginNarration(page, services)
    await openNarrationPage(page, services, true)
    for (const code of ['JM_BUDGET_ACCOUNT_MISSING', 'JM_BUDGET_EXCEEDED']) {
      await openGenerationTask(page, services, id)
      const button = page.getByTestId('narration-generation-submit-1')
      await expect(button).toBeDisabled()
      const view = await getBudgetViaApi(services, id)
      expect(view.account === null).toBe(code === 'JM_BUDGET_ACCOUNT_MISSING')
      const result = await ownerApi(services, 'POST', generationPath(services, id, '/submit'), {
        segmentIndex: 1,
        expectedVersion: (await getTaskViaApi(services, id)).version,
        idempotencyKey: 'reject-' + code,
      })
      expect(result.status, result.text).toBe(409)
      expect(result.body).toMatchObject({ code })
      const row = page.getByTestId('jm-price-1')
      await expect(row).toContainText(
        code === 'JM_BUDGET_ACCOUNT_MISSING' ? '账户未配置或余额不足' : '平台账户预算不足',
      )
      if (code === 'JM_BUDGET_ACCOUNT_MISSING') await expect(row).toContainText('费用未知，可能超出预算')
      await row.screenshot({ path: test.info().outputPath(code + '.png') })
      expect(bill.submitted).toHaveLength(0)
      expect(await getBudgetViaApi(services, id)).toMatchObject({ requests: [], reserved_total: 0 })
      if (code === 'JM_BUDGET_ACCOUNT_MISSING') {
        bill.unknown = false
        bill.prices = { '720p': { source: 'provider', estimate: '5.000000', charge: '5.000000' } }
        await seedGenerationWebUsage(services, { limit: 1000000, ratePerSecond: 500000 })
        await page.reload()
      }
    }
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
