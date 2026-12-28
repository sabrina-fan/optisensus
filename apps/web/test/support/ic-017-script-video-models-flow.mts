import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { modelRequests } from '../../../api/test/support/script-video-http-model-helpers.mts'
import { IC017_SCRIPTS_TWO, type ScriptVideoRuntime } from './ic-017-script-video-runtime.mts'
import {
  captureScriptVideoScreenshot,
  createCopyFromExample,
  editCopyFields,
  expectNoError,
  openScriptVideoPage,
  previewDraft,
  saveDraft,
  setRowSetting,
  waitActionDone,
} from './ic-017-script-video-ui.mts'

type TaskExpectation = {
  readonly kind: 'storyboard' | 'video'
  readonly itemKey: string
  readonly status: 'succeeded' | 'failed'
  readonly attempt: number
  readonly profileKey: string
  readonly text?: string
}

function taskCard(page: Page, kind: 'storyboard' | 'video', itemKey: string) {
  return page.locator(
    `[data-testid="script-video-task-item"][data-kind="${kind}"][data-item-key="${itemKey}"]`,
  )
}

async function expectTask(page: Page, expected: TaskExpectation): Promise<void> {
  const card = taskCard(page, expected.kind, expected.itemKey)
  await expect(card).toHaveAttribute('data-status', expected.status)
  await expect(card).toHaveAttribute('data-attempt', String(expected.attempt))
  await expect(card).toHaveAttribute('data-profile-key', expected.profileKey)
  await expect(card.getByTestId('script-video-task-status')).toHaveText(
    expected.status === 'succeeded' ? '成功' : '失败',
  )
  if (expected.text !== undefined) await expect(card).toContainText(expected.text)
}

async function expectTaskSummary(page: Page, version: number, total: number, failed: number): Promise<void> {
  const tasks = page.getByTestId('script-video-tasks')
  await expect(tasks).toContainText(`当前版本 v${version} · ${total} 项任务 · ${failed} 项失败`)
  await expect(page.getByTestId('script-video-task-item')).toHaveCount(total)
}

async function assertProfileOptions(page: Page): Promise<void> {
  const storyboardOptions = await page
    .getByTestId('script-video-storyboard-profile')
    .locator('option')
    .allTextContents()
  assert.ok(
    storyboardOptions.includes('合成模型 storyboard-default · vendor-l-storyboard-v1'),
    `分镜配置选项应来自模型网关: ${storyboardOptions.join(' | ')}`,
  )
  const videoOptions = await page
    .getByTestId('script-video-video-profile')
    .locator('option')
    .allTextContents()
  assert.ok(
    videoOptions.includes('合成模型 video-default · vendor-l-video-v1'),
    `视频配置选项应来自模型网关: ${videoOptions.join(' | ')}`,
  )
}

async function prepareTwoRowDraft(page: Page, name: string): Promise<string> {
  const copyId = await createCopyFromExample(page, name)
  await editCopyFields(page, { scriptsText: IC017_SCRIPTS_TWO })
  await previewDraft(page)
  await expect(page.getByTestId('script-video-preview')).toHaveAttribute('data-node-count', '6')
  await expect(page.getByTestId('script-video-preview')).toHaveAttribute('data-edge-count', '4')
  await setRowSetting(page, { itemKey: '01', ratio: '9:16', seconds: 8 })
  await setRowSetting(page, { itemKey: '02', ratio: '16:9', seconds: 12 })
  return copyId
}

async function enableGeneration(page: Page): Promise<void> {
  await page.getByTestId('script-video-ai-storyboard').check()
  await page.getByTestId('script-video-auto-generate').check()
  await page.getByTestId('script-video-storyboard-profile').selectOption('storyboard-default')
  await page.getByTestId('script-video-video-profile').selectOption('video-default')
}

async function expectGeneratedPreview(page: Page): Promise<void> {
  const promptNodes = page.locator('[data-testid="script-video-preview-node"][data-node-role="prompt"]')
  await expect(promptNodes).toHaveCount(2)
  for (let index = 0; index < 2; index += 1) {
    await expect(promptNodes.nth(index)).toContainText('synthetic:vendor-l-storyboard-v1:v1')
  }
  const videoNodes = page.locator('[data-testid="script-video-preview-node"][data-node-role="video"]')
  await expect(videoNodes).toHaveCount(2)
  for (let index = 0; index < 2; index += 1) {
    await expect(videoNodes.nth(index)).toContainText('succeeded')
    await expect(videoNodes.nth(index)).toContainText('素材版本 av_')
  }
}

async function assertGeneratedTasks(page: Page): Promise<void> {
  await expectTask(page, {
    kind: 'storyboard',
    itemKey: '01',
    status: 'succeeded',
    attempt: 1,
    profileKey: 'storyboard-default',
    text: 'synthetic:vendor-l-storyboard-v1:v1',
  })
  await expectTask(page, {
    kind: 'storyboard',
    itemKey: '02',
    status: 'succeeded',
    attempt: 1,
    profileKey: 'storyboard-default',
    text: '模型 vendor-l-storyboard-v1 · 渠道 http',
  })
  for (const [itemKey, size] of [
    ['01', '576x1024'],
    ['02', '1024x576'],
  ] as const) {
    await expectTask(page, {
      kind: 'video',
      itemKey,
      status: 'succeeded',
      attempt: 1,
      profileKey: 'video-default',
      text: `${size} ·`,
    })
    const card = taskCard(page, 'video', itemKey)
    await expect(card.getByTestId('script-video-task-asset')).toContainText('素材 ast_')
    await expect(card.getByTestId('script-video-task-asset')).toContainText('版本 av_')
  }
}

async function confirmRow(page: Page, item: string) {
  const card = taskCard(page, 'video', item)
  await expect(card).toHaveAttribute('data-status', 'pending')
  await card.getByTestId('script-video-quote').click()
  const dialog = page.getByTestId('video-cost-confirm')
  await expect(dialog).toContainText('可能超出预算')
  await captureScriptVideoScreenshot(page, '04-video-quote.png')
  await dialog.getByRole('button', { name: '知悉风险，继续生成' }).click()
  await expect(card).toHaveAttribute('data-status', 'succeeded', { timeout: 20000 })
}
async function runHappyGenerationFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  await prepareTwoRowDraft(page, 'AI 自动生成')
  await assertProfileOptions(page)
  await enableGeneration(page)
  await expect(page.getByTestId('script-video-storyboard-profile')).toHaveValue('storyboard-default')
  await expect(page.getByTestId('script-video-video-profile')).toHaveValue('video-default')
  const storyboardBefore = modelRequests(runtime.services.modelSimulator, 'script.storyboard').length
  const videoBefore = modelRequests(runtime.services.modelSimulator, 'media.generate').length
  await saveDraft(page, 2)
  await expectTaskSummary(page, 2, 4, 0)
  assert.equal(modelRequests(runtime.services.modelSimulator, 'media.generate').length, videoBefore)
  await confirmRow(page, '01')
  await confirmRow(page, '02')
  await assertGeneratedTasks(page)
  await expectGeneratedPreview(page)
  assert.equal(
    modelRequests(runtime.services.modelSimulator, 'script.storyboard').length,
    storyboardBefore + 2,
  )
  assert.equal(modelRequests(runtime.services.modelSimulator, 'media.generate').length, videoBefore + 2)
  const holds = runtime.services.modelSimulator.requests.filter(
    (entry) =>
      entry.method === 'POST' &&
      entry.path.startsWith('/v1/storage/assets/av_sim_') &&
      entry.path.endsWith('/holds'),
  )
  assert.ok(holds.length >= 2, '生成视频应通过统一平台登记存储占用')
  await captureScriptVideoScreenshot(page, '01-ai-generated.png')
  await expectNoError(page)
}

async function expectBlockedFailure(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  const videoBefore = modelRequests(runtime.services.modelSimulator, 'media.generate').length
  await saveDraft(page, 2)
  await expectTaskSummary(page, 2, 4, 4)
  for (const kind of ['storyboard', 'video'] as const) {
    for (const itemKey of ['01', '02']) {
      await expectTask(page, {
        kind,
        itemKey,
        status: 'failed',
        attempt: 1,
        profileKey: `${kind === 'storyboard' ? 'storyboard' : 'video'}-default`,
      })
      await expect(taskCard(page, kind, itemKey).getByTestId('script-video-task-error')).toBeVisible()
      await expect(taskCard(page, kind, itemKey).getByTestId('script-video-retry-task')).toBeVisible()
    }
  }
  for (const itemKey of ['01', '02']) {
    await expect(taskCard(page, 'video', itemKey).getByTestId('script-video-task-error')).toContainText(
      'SCRIPT_VIDEO_STORYBOARD_FAILED：AI 分镜未完成，无法生成视频',
    )
  }
  assert.equal(modelRequests(runtime.services.modelSimulator, 'media.generate').length, videoBefore)
  await expect(page.getByTestId('script-video-retry-all')).toBeEnabled()
  await captureScriptVideoScreenshot(page, '02-ai-failed.png')
}

async function retryFirstStoryboard(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  const videoBefore = modelRequests(runtime.services.modelSimulator, 'media.generate').length
  await taskCard(page, 'storyboard', '01').getByTestId('script-video-retry-task').click()
  await waitActionDone(page, 'retry-tasks')
  await confirmRow(page, '01')
  await expectTaskSummary(page, 2, 4, 2)
  await expectTask(page, {
    kind: 'storyboard',
    itemKey: '01',
    status: 'succeeded',
    attempt: 2,
    profileKey: 'storyboard-default',
  })
  await expectTask(page, {
    kind: 'video',
    itemKey: '01',
    status: 'succeeded',
    attempt: 2,
    profileKey: 'video-default',
    text: '576x1024 ·',
  })
  await expectTask(page, {
    kind: 'storyboard',
    itemKey: '02',
    status: 'failed',
    attempt: 1,
    profileKey: 'storyboard-default',
  })
  await expectTask(page, {
    kind: 'video',
    itemKey: '02',
    status: 'failed',
    attempt: 1,
    profileKey: 'video-default',
  })
  await expect(page.getByTestId('script-video-notice')).toContainText('仍有 2 项失败')
  assert.equal(modelRequests(runtime.services.modelSimulator, 'media.generate').length, videoBefore + 1)
}

async function retryRemaining(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  const videoBefore = modelRequests(runtime.services.modelSimulator, 'media.generate').length
  await page.getByTestId('script-video-retry-all').click()
  await waitActionDone(page, 'retry-tasks')
  await confirmRow(page, '02')
  await expectTaskSummary(page, 2, 4, 0)
  await expectTask(page, {
    kind: 'storyboard',
    itemKey: '01',
    status: 'succeeded',
    attempt: 2,
    profileKey: 'storyboard-default',
  })
  await expectTask(page, {
    kind: 'storyboard',
    itemKey: '02',
    status: 'succeeded',
    attempt: 2,
    profileKey: 'storyboard-default',
  })
  await expectTask(page, {
    kind: 'video',
    itemKey: '01',
    status: 'succeeded',
    attempt: 2,
    profileKey: 'video-default',
  })
  await expectTask(page, {
    kind: 'video',
    itemKey: '02',
    status: 'succeeded',
    attempt: 2,
    profileKey: 'video-default',
    text: '1024x576 ·',
  })
  await expect(page.getByTestId('script-video-notice')).toContainText('视频任务已更新')
  await expect(page.getByTestId('script-video-retry-all')).toBeDisabled()
  assert.equal(modelRequests(runtime.services.modelSimulator, 'media.generate').length, videoBefore + 1)
  await expectGeneratedPreview(page)
  await captureScriptVideoScreenshot(page, '03-ai-retried.png')
}

async function runFailureRetryFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  const simulator = runtime.services.modelSimulator
  simulator.setProfileEnabled(runtime.namespace, 'storyboard-default', false)
  await prepareTwoRowDraft(page, '失败后重试')
  await enableGeneration(page)
  await expectBlockedFailure(page, runtime)
  simulator.setProfileEnabled(runtime.namespace, 'storyboard-default', true)
  await retryFirstStoryboard(page, runtime)
  await retryRemaining(page, runtime)
  await expectNoError(page)
}

export async function runModelsFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  await openScriptVideoPage(page, runtime)
  await runHappyGenerationFlow(page, runtime)
  await runFailureRetryFlow(page, runtime)
}
