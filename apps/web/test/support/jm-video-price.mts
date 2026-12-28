import { expect, type Page, type TestInfo } from '@playwright/test'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import type { Bill } from './jm-cny-gateway.mts'
import {
  createGenerationTaskViaApi,
  openGenerationTask,
  WEB_GEN_PROFILE,
  getBudgetViaApi,
} from './jm-010-generation-web-flow.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'
export async function unpricedVideo(
  page: Page,
  info: TestInfo,
  deps: {
    bill: Bill
    services: NarrationWebServices
    open: (page: Page) => Promise<string[]>
    expectPending: (page: Page) => Promise<void>
  },
) {
  const { bill, services, open, expectPending } = deps
  const before = bill.submitted.length
  bill.unknown = true
  bill.confirmed = false
  const id = await createGenerationTaskViaApi(services, {
    name: '无价合成',
    budgetCny: '100',
    profileKey: WEB_GEN_PROFILE,
    segments: [{ text: '海浪映出星光。', duration: 10 }],
  })
  const blocked = await open(page)
  await openGenerationTask(page, services, id)
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    pricing_status: 'unverified',
    estimated_total_cny: null,
    shortfall_cny: null,
  })
  const price = page.getByTestId('jm-price-1')
  await expect(price).toContainText('费用未知，可能超出预算')
  await price.screenshot({ path: info.outputPath('unknown.png') })
  const sent = page.waitForRequest((r) => r.url().endsWith('/generation/submit'))
  await clickAndAwait(
    page,
    page.getByTestId('narration-generation-submit-1'),
    'POST',
    '/generation/submit',
    200,
  )
  expect((await sent).postDataJSON()).toMatchObject({ expectedPriceVersion: 'jm-web-v1' })
  await expectPending(page)
  await page.reload()
  await openGenerationTask(page, services, id)
  await expect(price).toContainText('费用未知')
  await expectPending(page)
  expect(await getBudgetViaApi(services, id)).toMatchObject({
    reserved_total: 0,
    requests: [{ reservation_id: null, status: 'review_required' }],
  })
  bill.confirmed = true
  await refreshCost(page)
  await expect(page.getByTestId('narration-task-available')).toContainText('96.750000 元')
  bill.refund = '1.000000'
  await refreshCost(page)
  await expect(page.getByTestId('narration-task-available')).toContainText('97.750000 元')
  await expect(price).toContainText('冲正 1.000000 元')
  await checkRemake(page, info)
  expect(bill.submitted.length).toBe(before + 1)
  expect(blocked).toEqual([])
}

async function checkRemake(page: Page, info: TestInfo) {
  await clickAndAwait(
    page,
    page.getByTestId('narration-generation-remake-preview-1'),
    'GET',
    '/generation/remake-preview',
    200,
  )
  await expect(page.getByTestId('narration-remake-cost-1')).toContainText('费用未知')
  await expect(page.getByTestId('narration-remake-confirm-1')).toBeEnabled()
  await page.getByTestId('narration-remake-preview-1').screenshot({ path: info.outputPath('remake.png') })
}

async function refreshCost(page: Page) {
  await clickAndAwait(
    page,
    page.getByTestId('narration-generation-refresh-1'),
    'POST',
    '/generation/refresh',
    200,
  )
}
