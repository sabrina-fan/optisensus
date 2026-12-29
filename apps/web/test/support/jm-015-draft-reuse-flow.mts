import { expect, type Page } from '@playwright/test'
import { assertNoSecretLeak } from './jm-001-narration-web-flow.mts'
import { startNarrationWebServices, type NarrationWebServices } from './jm-001-narration-web-services.mts'
import {
  applyJm015Library,
  assertJm015SafeExport,
  createJm015Task,
  downloadJm015Json,
  expectNotice,
  getJm015Draft,
  getJm015Prompts,
  getJm015Task,
  jm015DraftStatus,
  jm015Writes,
  openJm015Task,
  openJm015Workspace,
  saveJm015Task,
  updateJm015Task,
  waitJm015DraftBackup,
  type Jm015Task,
} from './jm-015-web-flow.mts'

export type Jm015ReuseState = {
  services: NarrationWebServices
  taskA: Jm015Task
  taskB: Jm015Task
  taskD: Jm015Task
  savedA: Jm015Task
  finalA: Jm015Task
}

const SEG_A0 = 'JM-015 第一段初始合成文案'
export const SEG_A1 = 'JM-015 第二段初始合成文案'
export const SEG_A0_NEW = 'JM-015 第一段更新合成文案'
const SEG_B0 = 'JM-015 任务B独立合成文案'
const SEG_D0 = 'JM-015 预算授权合成文案'
export const PROMPT_CUSTOM = 'JM-015 合成手改提示词：保持人物与产品参考一致'
export const DRAFT_NAME = 'JM-015 任务A未保存草稿名'

export async function setupJm015ReuseState(): Promise<Jm015ReuseState> {
  const services = await startNarrationWebServices({
    screenshotDir: '.scratch/delivery/evidence/JM-015',
    label: 'JM-015 草稿模板复用与复制换装',
    batch: 'jm015web',
    partSizeBytes: 1_048_576,
    email: 'web-jm-015-owner@example.test',
    viewerEmail: 'web-jm-015-viewer@example.test',
    media: true,
  })
  const initialA = await createJm015Task(services, {
    name: 'JM-015 合成任务A',
    script: `${SEG_A0}${SEG_A1}`,
    scene: 'JM-015 合成场景A',
    speed: 2,
    budget_cny: { currency: 'CNY', amount: '0.000300' },
    segments: [
      { index: 1, text: SEG_A0, duration: 6, status: 'draft', cost: 0, file: null },
      { index: 2, text: SEG_A1, duration: 7, status: 'draft', cost: 0, file: null },
    ],
  })
  const taskA = await applyJm015Library(services, initialA.id, services.authorizedLibraryId)
  const taskB = await createJm015Task(services, {
    name: 'JM-015 合成任务B',
    script: SEG_B0,
    scene: 'JM-015 合成场景B',
    speed: 1.5,
    budget_cny: { currency: 'CNY', amount: '0.000150' },
    segments: [{ index: 1, text: SEG_B0, duration: 5, status: 'draft', cost: 0, file: null }],
  })
  const taskD = await createJm015Task(services, {
    name: 'JM-015 预算授权任务',
    script: SEG_D0,
    scene: 'JM-015 合成场景D',
    speed: 1,
    // 历史任务已有支出却无币种，界面不能将原值当成人民币。
    budget: 200,
    spent: 50,
    segments: [{ index: 1, text: SEG_D0, duration: 5, status: 'draft', cost: 0, file: null }],
  })
  return { services, taskA, taskB, taskD, savedA: taskA, finalA: taskA }
}

async function draftBackupSwitchAndRestore(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
  traffic: Parameters<typeof jm015Writes>[0],
) {
  await openJm015Task(page, state.taskA.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${state.taskA.version}）`)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'idle')
  await expect(page.getByTestId('narration-prompt-text-2')).toBeVisible()
  await waitJm015DraftBackup(page, state.taskA.id, async () => {
    await page.getByTestId('narration-task-name').fill(DRAFT_NAME)
  })
  await services.screenshot(page, '01-task-a-draft-backed-up.png')
  const taskMutations = jm015Writes(traffic, services).filter(
    (request) => !new URL(request.url).pathname.endsWith(`/jm/tasks/${state.taskA.id}/draft`),
  )
  expect(taskMutations).toEqual([])
  const officialBefore = await getJm015Task(services, state.taskA.id)
  expect(officialBefore.name).toBe('JM-015 合成任务A')
  expect(officialBefore.version).toBe(state.taskA.version)
  const draftA = await getJm015Draft(services, state.taskA.id)
  expect(draftA?.pending).toBe(true)
  await openJm015Task(page, state.taskB.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${state.taskB.version}）`)
  await expect(page.getByTestId('narration-task-name')).toHaveValue('JM-015 合成任务B')
  await expect(page.getByTestId('narration-task-script')).toHaveValue(SEG_B0)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'idle')
  await openJm015Task(page, state.taskA.id)
  await expectNotice(page, 'ok', `已恢复未保存的编辑草稿（v${state.taskA.version}）`)
  await expect(page.getByTestId('narration-task-name')).toHaveValue(DRAFT_NAME)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'restored')
  await services.screenshot(page, '02-task-a-restored.png')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('narration-workspace')).toBeVisible()
  await openJm015Task(page, state.taskA.id)
  await expectNotice(page, 'ok', `已恢复未保存的编辑草稿（v${state.taskA.version}）`)
  await expect(page.getByTestId('narration-task-name')).toHaveValue(DRAFT_NAME)
  await services.screenshot(page, '03-reloaded-restored.png')
}

async function explicitlySaveDraft(page: Page, services: NarrationWebServices, state: Jm015ReuseState) {
  await expect(page.getByTestId('narration-prompt-text-2')).toBeVisible()
  await page.getByTestId('narration-segment-text-0').fill(SEG_A0_NEW)
  await page.getByTestId('narration-segment-duration-0').fill('8')
  await page.getByTestId('narration-prompt-text-2').fill(PROMPT_CUSTOM)
  await page.getByTestId('narration-shooting-mode').selectOption('selfie')
  await waitJm015DraftBackup(page, state.taskA.id, async () => {
    await page.getByTestId('narration-wardrobe').fill('合成白色外套')
  })
  await saveJm015Task(page, state.taskA.id)
  await expectNotice(page, 'ok', '已保存')
  const afterSaveVersion = state.taskA.version + 1
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${afterSaveVersion}`)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'saved')
  await services.screenshot(page, '04-task-a-explicit-saved.png')
  const savedA = await getJm015Task(services, state.taskA.id)
  expect(savedA.version).toBe(afterSaveVersion)
  expect(savedA.name).toBe(DRAFT_NAME)
  const savedSegments = savedA.segments as { text: string; duration: number }[]
  expect(savedSegments[0]?.text).toBe(SEG_A0_NEW)
  expect(savedSegments[0]?.duration).toBe(8)
  expect(savedSegments[1]?.text).toBe(SEG_A1)
  expect(savedA.script).toBe(`${SEG_A0_NEW}${SEG_A1}`)
  expect(savedA.shooting_mode).toBe('selfie')
  expect(savedA.wardrobe).toBe('合成白色外套')
  expect(savedA.spent).toBe(0)
  expect(savedA.budget).toBe(300)
  const prompts = (await getJm015Prompts(services, state.taskA.id)) as {
    segments: { prompt_override: string | null; is_custom: boolean }[]
    prompt_history: unknown[]
  }
  expect(prompts.segments[1]?.prompt_override).toBe(PROMPT_CUSTOM)
  expect(prompts.segments[1]?.is_custom).toBe(true)
  expect(prompts.prompt_history).toHaveLength(1)
  const clearedDraft = await getJm015Draft(services, state.taskA.id)
  expect(clearedDraft?.pending).toBe(false)
  await page.reload({ waitUntil: 'networkidle' })
  await openJm015Task(page, state.taskA.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${savedA.version}）`)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'idle')
  await expect(page.getByTestId('narration-task-name')).toHaveValue(DRAFT_NAME)
  await expect(page.getByTestId('narration-segment-text-0')).toHaveValue(SEG_A0_NEW)
  await expect(page.getByTestId('narration-prompt-text-2')).toHaveValue(PROMPT_CUSTOM)
  await expect(page.getByTestId('narration-shooting-mode')).toHaveValue('selfie')
  await expect(page.getByTestId('narration-wardrobe')).toHaveValue('合成白色外套')
  await services.screenshot(page, '05-reopened-saved-without-restore.png')
  state.savedA = savedA
}

export async function runDraftIsolationScenario(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
) {
  const { blocked, traffic } = await openJm015Workspace(page, services)
  await draftBackupSwitchAndRestore(page, services, state, traffic)
  await explicitlySaveDraft(page, services, state)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
}

async function conflictBackupAndRestore(page: Page, services: NarrationWebServices, state: Jm015ReuseState) {
  await openJm015Task(page, state.taskB.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${state.taskB.version}）`)
  const localName = 'JM-015 冲突本地草稿名'
  await waitJm015DraftBackup(page, state.taskB.id, async () => {
    await page.getByTestId('narration-task-name').fill(localName)
  })
  const external = await updateJm015Task(services, state.taskB.id, {
    expectedVersion: state.taskB.version,
    name: 'JM-015 外部更新名',
    script: state.taskB.script,
    scene: state.taskB.scene,
    speed: state.taskB.speed,
    budget: state.taskB.budget + 20,
  })
  expect(external.version).toBe(state.taskB.version + 1)
  await page.reload({ waitUntil: 'networkidle' })
  await openJm015Task(page, state.taskB.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${external.version}）`)
  await expect(page.getByTestId('narration-task-name')).toHaveValue('JM-015 外部更新名')
  const status = jm015DraftStatus(page)
  await expect(status).toHaveAttribute('data-state', 'conflict')
  await expect(page.getByTestId('narration-draft-restore')).toHaveText('查看并恢复编辑草稿')
  await services.screenshot(page, '06-draft-conflict.png')
  await page.getByTestId('narration-draft-restore').click()
  await expectNotice(page, 'ok', '已恢复未保存的编辑草稿')
  await expect(page.getByTestId('narration-task-name')).toHaveValue(localName)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'restored')
  const stillExternal = await getJm015Task(services, state.taskB.id)
  expect(stillExternal.name).toBe('JM-015 外部更新名')
  expect(stillExternal.version).toBe(external.version)
  await saveJm015Task(page, state.taskB.id)
  await expectNotice(page, 'ok', '已保存')
  const saved = await getJm015Task(services, state.taskB.id)
  expect(saved.name).toBe(localName)
  expect(saved.version).toBe(external.version + 1)
  await services.screenshot(page, '07-conflict-restored-saved.png')
}

async function conflictDiscard(page: Page, services: NarrationWebServices, state: Jm015ReuseState) {
  const saved = await getJm015Task(services, state.taskB.id)
  await waitJm015DraftBackup(page, state.taskB.id, async () => {
    await page.getByTestId('narration-task-name').fill('JM-015 待放弃草稿名')
  })
  const externalAgain = await updateJm015Task(services, state.taskB.id, {
    expectedVersion: saved.version,
    name: 'JM-015 外部再次更新名',
    script: saved.script,
    scene: saved.scene,
    speed: saved.speed,
    budget: saved.budget,
  })
  await page.reload({ waitUntil: 'networkidle' })
  await openJm015Task(page, state.taskB.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${externalAgain.version}）`)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'conflict')
  await page.getByTestId('narration-draft-discard').click()
  await expect(page.getByTestId('narration-task-name')).toHaveValue('JM-015 外部再次更新名')
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'idle')
  const stillExternalAgain = await getJm015Task(services, state.taskB.id)
  expect(stillExternalAgain.name).toBe('JM-015 外部再次更新名')
  expect(stillExternalAgain.version).toBe(externalAgain.version)
  await services.screenshot(page, '08-conflict-discarded.png')
}

export async function runDraftConflictScenario(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
) {
  const { blocked, traffic } = await openJm015Workspace(page, services)
  await conflictBackupAndRestore(page, services, state)
  await conflictDiscard(page, services, state)
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
}

export async function runBudgetHistoryScenario(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
) {
  const { blocked, traffic } = await openJm015Workspace(page, services)
  await openJm015Task(page, state.taskD.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${state.taskD.version}）`)
  const restartResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/jm/tasks/${state.taskD.id}/restart`),
  )
  await page.getByTestId('narration-task-restart').click()
  await page.getByTestId('narration-restart-confirm-submit').click()
  expect((await restartResponse).status()).toBe(200)
  await expectNotice(page, 'ok', '已在当前任务开始第2轮')
  const after = await getJm015Task(services, state.taskD.id)
  expect(after.id).toBe(state.taskD.id)
  expect(after.round_number).toBe(2)
  expect(after.spent).toBe(0)
  expect(after.budget).toBe(200)
  const history = page.getByTestId('narration-round-history')
  await expect(history).toHaveAttribute('data-loaded', 'true')
  const item = page.getByTestId('narration-round-item')
  await expect(item).toHaveAttribute('data-budget', '200')
  await expect(item).toHaveAttribute('data-spent', '50')
  await expect(item).toHaveAttribute('data-authorized', 'true')
  await expect(item).toContainText('预算 费用待核对 · 支出 费用待核对 · 已授权计费')
  const exportedDownload = await downloadJm015Json(page, page.getByTestId('narration-export-script'))
  assertJm015SafeExport(exportedDownload.text, services)
  const budgetSummary = exportedDownload.data.budget_summary as {
    limit: number
    spent: number
    remaining: number
  }
  expect(budgetSummary.limit).toBe(200)
  expect(budgetSummary.spent).toBe(0)
  expect(budgetSummary.remaining).toBe(200)
  const exportHistory = exportedDownload.data.history as Record<string, unknown>[]
  expect(exportHistory[0]?.spent).toBe(50)
  expect(exportHistory[0]?.authorized).toBe(true)
  await services.screenshot(page, '14-budget-authorized-history.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
}

export async function runViewerExportScenario(
  page: Page,
  services: NarrationWebServices,
  state: Jm015ReuseState,
) {
  const { blocked, traffic } = await openJm015Workspace(page, services, false)
  await openJm015Task(page, state.taskA.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${state.finalA.version}）`)
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await expect(page.getByTestId('narration-task-restart')).toBeDisabled()
  await expect(page.getByTestId('narration-save-as-template')).toBeDisabled()
  await expect(page.getByTestId('narration-export-script')).toBeEnabled()
  await expect(page.getByTestId('narration-round-history')).toHaveAttribute('data-loaded', 'true')
  await expect(page.getByTestId('narration-round-item')).toHaveCount(1)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'idle')
  const exported = await downloadJm015Json(page, page.getByTestId('narration-export-script'))
  assertJm015SafeExport(exported.text, services)
  expect(exported.data.schema_version).toBe('jm.edit-script.export.v1')
  expect(exported.data.task_id).toBe(state.taskA.id)
  expect(jm015Writes(traffic, services)).toEqual([])
  await services.screenshot(page, '17-viewer-export-only.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
}
