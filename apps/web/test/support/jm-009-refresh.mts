import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openNarrationPage } from './jm-004-transcription-web-flow.mts'
import {
  createGenerationTaskViaApi,
  openGenerationTask,
  WEB_GEN_PROFILE,
} from './jm-010-generation-web-flow.mts'
import { submitOperationCount } from './jm-011-remake-web-flow.mts'

export async function verifyBudgetConflict(
  page: Page,
  services: NarrationWebServices,
  open: (page: Page) => Promise<string[]>,
) {
  const id = await createGenerationTaskViaApi(services, {
    name: '山谷账本',
    segments: [{ text: '晨雾尚未散去。', duration: 5 }],
    profileKey: WEB_GEN_PROFILE,
  })
  const blocked = await open(page)
  const before = submitOperationCount(services)
  await openGenerationTask(page, services, id)
  const submit = page.getByTestId('narration-generation-submit-1')
  await expect(submit).toBeEnabled()
  const other = await page.context().newPage()
  await blockExternal(other, services.webBase, blocked, [services.assetsBase])
  await openNarrationPage(other, services, true)
  await openGenerationTask(other, services, id)
  await expect(other.getByTestId('narration-budget-cap-input')).toHaveValue('5000')
  await other.getByTestId('narration-budget-cap-input').fill('4300')
  await other.getByTestId('narration-budget-cap-save').click()
  await expect(other.getByTestId('jm-price-1')).toContainText('4,300')
  await other.close()

  const cap = page.getByTestId('narration-budget-cap-input')
  const script = page.getByTestId('narration-task-script')
  await cap.fill('4100')
  const resume = await pauseBudget(page, id)
  try {
    await script.fill('保留本地编辑。')
    await expect(submit).toBeDisabled()
  } finally {
    await resume()
  }
  const panel = page.getByTestId('narration-budget-panel')
  await expect(panel).toContainText('版本冲突')
  await expect(script).toHaveValue('保留本地编辑。')
  await expect(cap).toHaveValue('4100')
  await expect(submit).toBeDisabled()
  await expect(page.getByTestId('narration-budget-cap-save')).toBeDisabled()
  await expect(page.getByTestId('narration-budget-reserve-1')).toHaveCount(0)
  await panel.screenshot({ path: services.screenshotDir + '/budget-conflict.png' })
  await panel.getByRole('button', { name: '同步最新任务' }).click()
  await expect(page.getByTestId('narration-budget-status')).toBeVisible()
  await expect(cap).toHaveValue('4100')
  await expect(page.getByTestId('jm-price-1')).toContainText('4,300')
  await page.getByTestId('narration-draft-restore').click()
  await expect(script).toHaveValue('保留本地编辑。')
  expect(submitOperationCount(services)).toBe(before)
  expect(blocked).toEqual([])
}

export async function verifyLateBudget(
  page: Page,
  services: NarrationWebServices,
  open: (page: Page) => Promise<string[]>,
) {
  const create = (name: string) =>
    createGenerationTaskViaApi(services, {
      name,
      segments: [{ text: name, duration: 5 }],
      profileKey: WEB_GEN_PROFILE,
    })
  const first = await create('清晨')
  const second = await create('日落')
  const blocked = await open(page)
  const before = submitOperationCount(services)
  await openGenerationTask(page, services, first)
  const submit = page.getByTestId('narration-generation-submit-1')
  await expect(submit).toBeEnabled()
  const resume = await pauseBudget(page, first)
  try {
    await openGenerationTask(page, services, second)
    await expect(submit).toBeEnabled()
    await page.getByTestId('narration-budget-cap-input').fill('3200')
  } finally {
    await resume()
  }
  await expect(page.getByTestId('narration-task-name')).toHaveValue('日落')
  await expect(page.getByTestId('narration-budget-cap-input')).toHaveValue('3200')
  await expect(submit).toBeEnabled()
  expect(submitOperationCount(services)).toBe(before)
  expect(blocked).toEqual([])
}

async function pauseBudget(page: Page, id: string) {
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/tasks/' + id + '/budget',
    async (route) => {
      const response = await route.fetch()
      await paused
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const response = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/tasks/' + id + '/budget'))
  await page.getByTestId('narration-budget-refresh').click()
  await expect(page.getByTestId('narration-budget-refresh')).toBeDisabled()
  return async () => {
    release()
    await response
  }
}
