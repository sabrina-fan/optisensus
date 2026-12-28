import type { JmGenerationRefreshResult } from '../../lib/jm-generation-types.ts'
import { expect, type Page, type TestInfo } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { loginNarration } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openNarrationPage } from './jm-004-transcription-web-flow.mts'
import {
  openGenerationTask,
  createGenerationTaskViaApi,
  submitGenerationViaApi,
  seedTourProgressProfile,
  WEB_GEN_ASYNC_PROFILE,
  seedGeneratedArtifact,
} from './jm-010-generation-web-flow.mts'
import { prepareAsyncRecoveryTask, readBudget, submitOperationCount } from './jm-011-remake-web-flow.mts'

// 让模拟供应商在后台定时恢复扫描期间维持在途，页面按原单请求时再允许返回完成。
export function waitForPageQuery(page: Page, services: NarrationWebServices, taskId: string) {
  services.simulator.setCredentialStatus(services.namespace, 'vendor-seedance', 'revoked')
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/tasks/' + taskId + '/generation/refresh'))
      services.simulator.setCredentialStatus(services.namespace, 'vendor-seedance', 'active')
  })
}

export async function verifyProgress(page: Page, services: NarrationWebServices, info: TestInfo) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const before = submitOperationCount(services)
  const { taskId, pending } = await prepareAsyncRecoveryTask(services, WEB_GEN_ASYNC_PROFILE, {
    name: '合成口播自动更新',
    idempotencyKey: 'progress-narration',
  })
  waitForPageQuery(page, services, taskId)
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  const status = page.getByTestId('narration-generation-state-1')
  const panel = page.getByTestId('narration-generation-panel')
  const path = '/tasks/' + taskId + '/generation/refresh'
  const started = Date.now()
  await openGenerationTask(page, services, taskId)
  await expect(status).toHaveAttribute('data-status', 'pending')
  await panel.screenshot({ path: info.outputPath('before.png') })
  const draft = page.getByTestId('narration-task-script')
  await draft.fill('这是未保存的合成草稿')
  const response = await page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(path), {
    timeout: 7500,
  })
  expect(response.request().postDataJSON()).toMatchObject({ attemptId: pending.attemptId })
  expect(Date.now() - started).toBeGreaterThanOrEqual(2800)
  const { attempt } = (await response.json()) as JmGenerationRefreshResult
  expect(attempt.status).toBe('succeeded')
  seedGeneratedArtifact(services, attempt)
  await expect(status).toHaveAttribute('data-status', 'succeeded')
  await expect(draft).toHaveValue('这是未保存的合成草稿')
  await panel.screenshot({ path: info.outputPath('after.png') })
  const read = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/read-grants'))
  await page.getByRole('button', { name: '查看第1段成片' }).click({ timeout: 3000 })
  expect((await read).request().postDataJSON()).toMatchObject({
    purpose: 'preview',
    versionId: attempt.versionId,
  })
  await expect(page.getByTestId('generation-result-player')).toBeVisible()
  expect(submitOperationCount(services) - before).toBe(1)
  const budget = await readBudget(services, taskId)
  expect(budget.reserved_total).toBe(0)
  expect(budget.requests).toHaveLength(1)
  expect(budget.reconciliation.balanced).toBe(true)
  expect(blocked).toEqual([])
}

export async function progressMode(
  page: Page,
  services: NarrationWebServices,
  mode: 'tour' | 'remake',
  info: TestInfo,
) {
  const { createLibrary } = await import('./jm-001-narration-web-fixtures.mts')
  const { singlePortrait } = await import('../../../api/test/support/jm-008-synthetic-portrait.mts')
  const { previewRemakeThroughUi, confirmRemakeThroughUi } = await import('./jm-011-remake-web-flow.mts')
  const { uploadClipViaApi } = await import('./jm-014-composition-web-flow.mts')
  const { syntheticClip } = await import('../../../api/test/support/jm-014-composition-media.mts')
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const before = submitOperationCount(services)
  if (mode === 'tour') seedTourProgressProfile(services)
  const params =
    mode === 'tour'
      ? {
          tourLibrary: await createLibrary(services.apiBase, services.ownerCookie, services.workspaceId, {
            name: '合成带看人物',
            validUntil: null,
            tourPortrait: singlePortrait(),
          }),
        }
      : {}
  const taskId = await createGenerationTaskViaApi(services, {
    ...params,
    name: '更新' + mode,
    profileKey: mode === 'tour' ? 'tour-progress-async' : WEB_GEN_ASYNC_PROFILE,
    segments: [{ text: '我们从生产区走向包装区。', duration: 5 }],
  })
  if (mode === 'tour') {
    const attempt = await submitGenerationViaApi(services, taskId, 1, 'tour-progress')
    expect(attempt.status).toBe('pending')
    waitForPageQuery(page, services, taskId)
  } else
    await uploadClipViaApi(services, taskId, 0, syntheticClip({ color: 'red', seconds: 4 }), '待重做.mp4')
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, taskId)
  if (mode === 'remake') {
    const preview = await previewRemakeThroughUi(page, taskId, 1)
    expect(preview.blockers).toEqual([])
    await confirmRemakeThroughUi(page, taskId, 1, 200)
  }
  const state = page.getByTestId('narration-generation-state-1')
  await expect(state).toHaveAttribute('data-status', 'pending')
  const panel = page.getByTestId('narration-generation-panel')
  await panel.screenshot({ path: info.outputPath('before.png') })
  await expect(state).toHaveAttribute('data-status', 'succeeded', { timeout: 10000 })
  await expect(page.getByTestId('narration-generation-version-1')).toContainText(
    mode === 'tour' ? 'v1' : 'v2',
  )
  await panel.screenshot({ path: info.outputPath('after.png') })
  expect(submitOperationCount(services) - before).toBe(1)
  const budget = await readBudget(services, taskId)
  expect(budget.requests).toHaveLength(1)
  expect(budget.reserved_total).toBe(0)
  expect(blocked).toEqual([])
}
