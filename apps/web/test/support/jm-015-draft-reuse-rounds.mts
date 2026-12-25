import { expect, type Page } from '@playwright/test'
import { syntheticPng } from '../../../api/test/support/jm-006-http-fixtures.mts'
import { assertNoSecretLeak } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { fillCrop, uploadReference } from './jm-008-reference-web-common.mts'
import {
  DRAFT_NAME,
  PROMPT_CUSTOM,
  SEG_A0_NEW,
  SEG_A1,
  type Jm015ReuseState,
} from './jm-015-draft-reuse-flow.mts'
import {
  assertJm015SafeExport,
  downloadJm015Json,
  expectNotice,
  getJm015Prompts,
  getJm015References,
  getJm015Task,
  openJm015Task,
  openJm015Workspace,
  type Jm015Task,
} from './jm-015-web-flow.mts'

async function bindReferenceAndCancelRestart(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
  traffic: Awaited<ReturnType<typeof openJm015Workspace>>['traffic'],
): Promise<Jm015Task> {
  await openJm015Task(page, state.taskA.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${state.savedA.version}）`)
  await expect(page.getByTestId('narration-round-history')).toHaveAttribute('data-loaded', 'true')
  await expect(page.getByTestId('narration-round-history')).toContainText('历史视频与记录（0轮）')
  await fillCrop(page, 'jm-ref-product', { x: '100', y: '50', width: '200', height: '240' })
  await uploadReference(page, 'product', {
    name: 'product-cover.png',
    mimeType: 'image/png',
    buffer: syntheticPng(800, 600, [40, 120, 200]),
  })
  await expectNotice(page, 'ok', '已绑定产品参考')
  const withReference = await getJm015Task(services, state.taskA.id)
  expect(withReference.version).toBeGreaterThan(state.savedA.version)
  await services.screenshot(page, '09-task-a-reference-bound.png')
  await page.getByTestId('narration-task-restart').click()
  const confirm = page.getByTestId('narration-restart-confirm')
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText('当前任务准备新一轮；上一轮归入历史，不新增任务、不自动生成或扣费')
  await services.screenshot(page, '10-restart-confirm.png')
  await page.getByTestId('narration-restart-confirm-cancel').click()
  await expect(confirm).toHaveCount(0)
  const restartedEarly = traffic.requests.filter(
    (request) => request.method === 'POST' && request.url.endsWith(`/tasks/${state.taskA.id}/restart`),
  )
  expect(restartedEarly).toEqual([])
  return withReference
}

async function confirmRestartAndAssertHistory(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
  withReference: Jm015Task,
): Promise<Jm015Task> {
  const restartResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/jm/tasks/${state.taskA.id}/restart`),
  )
  await page.getByTestId('narration-task-restart').click()
  await page.getByTestId('narration-restart-confirm-submit').click()
  expect((await restartResponse).status()).toBe(200)
  await expectNotice(page, 'ok', '已在当前任务开始第2轮')
  const afterRestart = await getJm015Task(services, state.taskA.id)
  expect(afterRestart.id).toBe(state.taskA.id)
  expect(afterRestart.round_number).toBe(2)
  expect(afterRestart.version).toBe(withReference.version + 1)
  expect(afterRestart.spent).toBe(0)
  expect(afterRestart.budget).toBe(300)
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${afterRestart.version}`)
  const history = page.getByTestId('narration-round-history')
  await expect(history).toHaveAttribute('data-loaded', 'true')
  await expect(history).toContainText('历史视频与记录（1轮）')
  const roundItem = page.getByTestId('narration-round-item')
  await expect(roundItem).toHaveCount(1)
  await expect(roundItem).toHaveAttribute('data-round-number', '1')
  await expect(roundItem).toHaveAttribute('data-budget', '300')
  await expect(roundItem).toHaveAttribute('data-spent', '0')
  await expect(roundItem).toHaveAttribute('data-authorized', 'false')
  await expect(roundItem).toContainText(DRAFT_NAME)
  await expect(roundItem).toContainText(SEG_A0_NEW)
  await expect(roundItem).toContainText(SEG_A1)
  await expect(page.getByTestId('narration-round-download-full_video')).toHaveCount(0)
  await services.screenshot(page, '11-restarted-history.png')
  return afterRestart
}

async function assertRoundRecordDownload(page: Page, services: NarrationWebServices, state: Jm015ReuseState) {
  const recordDownload = await downloadJm015Json(page, page.getByTestId('narration-round-download-record'))
  expect(recordDownload.name).toBe('第1轮-文案与生成记录.json')
  assertJm015SafeExport(recordDownload.text, services)
  expect(recordDownload.data.schema_version).toBe('jm.generation-record.v1')
  expect(recordDownload.data.task_id).toBe(state.taskA.id)
  expect(recordDownload.data.round_number).toBe(1)
  expect(recordDownload.data.name).toBe(DRAFT_NAME)
  expect(recordDownload.data.budget).toBe(300)
  expect(recordDownload.data.spent).toBe(0)
  expect(recordDownload.data.authorized).toBe(false)
  expect(recordDownload.data.segments).toHaveLength(2)
  expect(recordDownload.data.prompt_history).toHaveLength(1)
  const recordReferences = recordDownload.data.references as Record<string, unknown>[]
  const productReference = recordReferences.find((entry) => entry.role === 'product')
  expect(productReference?.file_name).toBe('product-cover.png')
  expect(productReference?.status).toBe('active')
}

async function assertPromptsReferencesAfterRestart(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
) {
  const promptsAfter = (await getJm015Prompts(services, state.taskA.id)) as {
    segments: { is_custom: boolean; prompt_override: string | null }[]
    prompt_history: unknown[]
  }
  expect(promptsAfter.segments[1]?.is_custom).toBe(true)
  expect(promptsAfter.segments[1]?.prompt_override).toBe(PROMPT_CUSTOM)
  expect(promptsAfter.prompt_history).toHaveLength(1)
  const refsAfter = await getJm015References(services, state.taskA.id)
  expect((refsAfter.references as { product?: { status?: string } }).product?.status).toBe('active')
}

async function assertEditScriptExport(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
  afterRestart: Jm015Task,
) {
  const exportDownload = await downloadJm015Json(page, page.getByTestId('narration-export-script'))
  expect(exportDownload.name).toBe(`${DRAFT_NAME}-剪辑稿-v${afterRestart.version}.json`)
  assertJm015SafeExport(exportDownload.text, services)
  const exported = exportDownload.data
  expect(exported.schema_version).toBe('jm.edit-script.export.v1')
  expect(exported.task_id).toBe(state.taskA.id)
  expect(exported.task_version).toBe(afterRestart.version)
  expect(exported.round).toEqual({ number: 2, key: afterRestart.round_key })
  expect(exported.task_name).toBe(DRAFT_NAME)
  const planned = exported.planned_segments as Record<string, unknown>[]
  expect(planned).toHaveLength(2)
  expect(planned[0]?.text).toBe(SEG_A0_NEW)
  expect(planned[0]?.duration).toBe(8)
  expect(planned[1]?.text).toBe(SEG_A1)
  expect(planned[1]?.duration).toBe(7)
  expect(planned[1]?.prompt_override).toBe(PROMPT_CUSTOM)
  const promptSummary = exported.prompts as { custom_count: number; history: unknown[] }
  expect(promptSummary.custom_count).toBe(1)
  expect(promptSummary.history).toHaveLength(1)
  const exportReferences = exported.references as Record<string, unknown>[]
  const exportProduct = exportReferences.find((entry) => entry.role === 'product')
  expect(exportProduct?.file_name).toBe('product-cover.png')
  expect(exportProduct?.status).toBe('active')
  const budgetSummary = exported.budget_summary as {
    limit: number
    spent: number
    remaining: number
    requests: unknown[]
  }
  expect(budgetSummary.limit).toBe(300)
  expect(budgetSummary.spent).toBe(0)
  expect(budgetSummary.remaining).toBe(300)
  expect(budgetSummary.requests).toEqual([])
  const exportHistory = exported.history as Record<string, unknown>[]
  expect(exportHistory).toHaveLength(1)
  expect(exportHistory[0]?.round_number).toBe(1)
  expect(exportHistory[0]?.output).toBeNull()
  await expectNotice(page, 'ok', '已导出剪辑稿')
  await services.screenshot(page, '12-edit-script-exported.png')
}

async function saveAsTemplateAndAssertFinal(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
  afterRestart: Jm015Task,
  withReference: Jm015Task,
) {
  const templateResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/jm/tasks/${state.taskA.id}/save-as-template`),
  )
  await page.getByTestId('narration-save-as-template').click()
  const templateResult = await templateResponse
  expect(templateResult.status()).toBe(200)
  await expectNotice(page, 'ok', '已保存为素材模板')
  const finalA = await getJm015Task(services, state.taskA.id)
  expect(finalA.version).toBe(afterRestart.version + 1)
  expect(finalA.libraryId).not.toBe(afterRestart.libraryId)
  const finalMedia = finalA.media as { person?: { sha256?: string } }
  const refMedia = withReference.media as { person?: { sha256?: string } }
  expect(finalMedia.person?.sha256).toBe(refMedia.person?.sha256)
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${finalA.version}`)
  await services.screenshot(page, '13-template-saved.png')
  state.finalA = finalA
}

export async function runTemplateExportScenario(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
) {
  const { blocked, traffic } = await openJm015Workspace(page, services)
  const withReference = await bindReferenceAndCancelRestart(page, services, state, traffic)
  const afterRestart = await confirmRestartAndAssertHistory(page, services, state, withReference)
  await assertRoundRecordDownload(page, services, state)
  await assertPromptsReferencesAfterRestart(page, services, state)
  await assertEditScriptExport(page, services, state, afterRestart)
  await saveAsTemplateAndAssertFinal(page, services, state, afterRestart, withReference)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
}
