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
  await expect(other.getByTestId('narration-budget-cap-input')).toHaveValue('0.005')
  await other.getByTestId('narration-budget-cap-input').fill('0.0043')
  await other.getByTestId('narration-budget-cap-save').click()
  await expect(other.getByTestId('jm-price-1')).toHaveText(/^本段可提交 · 任务可用 0\.004300 元渠道报价/u)
  await other.close()

  const cap = page.getByTestId('narration-budget-cap-input')
  const script = page.getByTestId('narration-task-script')
  await cap.fill('0.0041')
  const resume = await pauseBudget(page, id)
  try {
    await script.fill('保留本地编辑。')
    await expect(submit).toBeDisabled()
  } finally {
    await resume()
  }
  const panel = page.getByTestId('narration-budget-panel')
  await expect(panel).toContainText('版本冲突')
  await expect(page.getByTestId('jm-price-1')).not.toContainText(/微元|\d+(?:\.\d+)? 元/u)
  await expect(page.getByTestId('jm-cost-summary')).toHaveText(/^待核价 · .+$/u)
  await expect(page.getByTestId('jm-cost-summary')).not.toContainText('已花费')
  await expect(script).toHaveValue('保留本地编辑。')
  await expect(cap).toHaveValue('0.0041')
  await expect(submit).toBeDisabled()
  await expect(page.getByTestId('narration-budget-cap-save')).toBeDisabled()
  await expect(page.getByTestId('narration-budget-reserve-1')).toHaveCount(0)
  await panel.screenshot({ path: services.screenshotDir + '/budget-conflict.png' })
  await panel.getByRole('button', { name: '同步最新任务' }).click()
  await expect(page.getByTestId('narration-budget-status')).toBeVisible()
  await expect(cap).toHaveValue('0.0041')
  await expect(page.getByTestId('jm-price-1')).toHaveText(/^本段可提交 · 任务可用 0\.004300 元渠道报价/u)
  await page.getByTestId('narration-draft-restore').click()
  await expect(script).toHaveValue('保留本地编辑。')
  expect(submitOperationCount(services)).toBe(before)
  expect(blocked).toEqual([])
}

function legacyBudget(body: { task: object }) {
  return { ...body, task: { ...body.task, spent_cny: undefined, spent: 100.25 } }
}

export async function verifyLateBudget(
  page: Page,
  services: NarrationWebServices,
  open: (page: Page) => Promise<string[]>,
) {
  const create = (name: string) =>
    createGenerationTaskViaApi(services, {
      name,
      budgetCny: name === '清晨' ? '0.004300' : '0.005000',
      segments: [{ text: name, duration: 5 }],
      profileKey: WEB_GEN_PROFILE,
    })
  const first = await create('清晨')
  const second = await create('日落')
  const blocked = await open(page)
  const before = submitOperationCount(services)
  // 只在首任务预算读响应模拟含小数旧支出的存量档案，使迟到的金额与次任务可辨。
  await page.route('**/tasks/' + first + '/budget', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: legacyBudget(await response.json()) })
  })
  const legacy = page.waitForResponse((r) => r.url().endsWith('/tasks/' + first + '/budget'))
  await openGenerationTask(page, services, first)
  const raw = (await (await legacy).json()) as { task: Record<string, unknown> }
  expect(raw.task.spent).toBe(100.25)
  expect(raw.task).not.toHaveProperty('spent_cny')
  await expect(page.getByTestId('jm-cost-summary')).toHaveText(
    /^预计 0\.000500 元 · 预留 0\.000000 元 · 任务可用 0\.004300 元 · /u,
  )
  await expect(page.getByTestId('jm-price-1')).toHaveText(/^本段可提交 · 任务可用 0\.004300 元渠道报价/u)
  await expect(page.getByTestId('jm-cost-summary')).not.toContainText(/100\.25|微元/u)
  await expect(page.getByTestId('jm-price-1')).not.toContainText(/100\.25|微元/u)
  const submit = page.getByTestId('narration-generation-submit-1')
  await expect(submit).toBeEnabled()
  const resume = await pauseBudget(page, first, true)
  try {
    await expect(page.getByTestId('jm-cost-summary')).toHaveText(/^待核价 · .+$/u)
    await openGenerationTask(page, services, second)
    await expect(submit).toBeEnabled()
    await page.getByTestId('narration-budget-cap-input').fill('0.0032')
  } finally {
    await resume()
  }
  await expect(page.getByTestId('narration-task-name')).toHaveValue('日落')
  await expect(page.getByTestId('narration-budget-cap-input')).toHaveValue('0.0032')
  await expect(page.getByTestId('jm-price-1')).toHaveText(/^本段可提交 · 任务可用 0\.005000 元渠道报价/u)
  await expect(page.getByTestId('jm-cost-summary')).toHaveText(
    /^预计 0\.000500 元 · 预留 0\.000000 元 · 任务可用 0\.005000 元 · /u,
  )
  await expect(submit).toBeEnabled()
  expect(submitOperationCount(services)).toBe(before)
  expect(blocked).toEqual([])
}

async function pauseBudget(page: Page, id: string, legacy = false) {
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/tasks/' + id + '/budget',
    async (route) => {
      const response = await route.fetch()
      await paused
      if (legacy) await route.fulfill({ response, json: legacyBudget(await response.json()) })
      else await route.fulfill({ response })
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
