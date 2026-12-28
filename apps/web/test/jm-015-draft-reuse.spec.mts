import { expect, test } from '@playwright/test'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import {
  runBudgetHistoryScenario,
  runDraftConflictScenario,
  runDraftIsolationScenario,
  runViewerExportScenario,
  setupJm015ReuseState,
  type Jm015ReuseState,
} from './support/jm-015-draft-reuse-flow.mts'
import { runCompositionHistoryScenario } from './support/jm-015-draft-reuse-composition.mts'
import { runTemplateExportScenario } from './support/jm-015-draft-reuse-rounds.mts'
import {
  downloadJm015Json,
  expectNotice,
  openJm015Task,
  openJm015Workspace,
} from './support/jm-015-web-flow.mts'

let state: Jm015ReuseState

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  state = await setupJm015ReuseState()
  await configureSegmentReviewBudgets(state.services)
})

test.afterAll(async () => {
  await state?.services.close()
})

test('JM-015 错任务剪辑稿不落盘，重新导出只下载当前任务', async ({ page }, info) => {
  const { services, taskA, taskB } = state
  const { blocked } = await openJm015Workspace(page, services)
  await openJm015Task(page, taskA.id)
  await expectNotice(page, 'ok', `已打开口播任务（v${taskA.version}）`)
  const button = page.getByTestId('narration-export-script')
  const downloads: string[] = []
  page.on('download', (file) => downloads.push(file.suggestedFilename()))
  await page.route(
    `**/tasks/${taskA.id}/edit-script`,
    async (route) => {
      const url = route.request().url().replace(taskA.id, taskB.id)
      const other = await route.fetch({ url, maxRedirects: 0 })
      expect(other.status()).toBe(200)
      await route.fulfill({ response: other })
    },
    { times: 1 },
  )
  await button.click()
  await expectNotice(page, 'error', '剪辑稿导出响应异常')
  await page.screenshot({ path: info.outputPath('wrong-task.png') })
  const saved = await downloadJm015Json(page, button)
  expect(saved.data.task_id).toBe(taskA.id)
  expect(saved.data.task_version).toBe(taskA.version)
  expect(downloads).toEqual([saved.name])
  expect(blocked).toEqual([])
})

test('JM-015 草稿按任务隔离与恢复、未保存不覆盖正式任务、显式保存合并分段提示词与风格', async ({ page }) => {
  test.setTimeout(240_000)
  await runDraftIsolationScenario(page, state.services, state)
})

test('JM-015 草稿冲突不覆盖表单与正式任务，可查看恢复后显式保存，也可放弃草稿', async ({ page }) => {
  test.setTimeout(240_000)
  await runDraftConflictScenario(page, state.services, state)
})

test('JM-015 参考与重制确认、历史记录下载、提示词引用计划段保持、剪辑稿导出与模板保存', async ({ page }) => {
  test.setTimeout(300_000)
  await runTemplateExportScenario(page, state.services, state)
})

test('JM-015 历史轮次预算支出与授权一致，重制后新轮支出清零', async ({ page }) => {
  test.setTimeout(180_000)
  await runBudgetHistoryScenario(page, state.services, state)
})

test('JM-015 成片历史下载完整视频、分段与生成记录，导出历史一致并过滤敏感字段', async ({ page }) => {
  test.setTimeout(360_000)
  await runCompositionHistoryScenario(page, state.services)
})

test('JM-015 只读成员可查看历史并导出剪辑稿，不能保存重制或写入草稿', async ({ page }) => {
  test.setTimeout(180_000)
  await runViewerExportScenario(page, state.services, state)
})
