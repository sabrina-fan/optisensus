import { videoBill } from './support/jm-cny-gateway.mts'
import assert from 'node:assert/strict'
import { expect, test } from '@playwright/test'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { finishWebAudit } from './support/jm-010-generation-web-audit.mts'
import {
  createGenerationTaskViaApi,
  openGenerationTask,
  seedGeneratedArtifact,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  submitGenerationViaApi,
  WEB_GEN_PROFILE,
} from './support/jm-010-generation-web-flow.mts'
import { loginNarration, recordNarrationTraffic } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { LINE, resetSegmentReviewScenario } from './support/jm-013-segment-review-web-flow.mts'
import {
  downloadSegmentThroughUi,
  jm011Screenshot,
  JM011_SCREENSHOT_DIR,
  previewRemakeThroughUi,
  sha256Hex,
} from './support/jm-011-remake-web-flow.mts'
import { runRecoveryWebScenario } from './support/jm-011-recovery-web-scenario.mts'
import { runRemakeWebScenario } from './support/jm-011-remake-web-scenario.mts'
import { syntheticClip } from '../../api/test/support/jm-014-composition-media.mts'

let services: NarrationWebServices
let clips: { red4: Buffer; blue4: Buffer }

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    bill: videoBill(),
    screenshotDir: JM011_SCREENSHOT_DIR,
    label: 'JM-011 恢复、停止与单段重做 Web',
    batch: 'jm011web',
    email: 'web-jm-011-owner@example.test',
    viewerEmail: 'web-jm-011-viewer@example.test',
    partSizeBytes: 1_048_576,
  })
  await configureSegmentReviewBudgets(services)
  seedGenerationWebProfiles(services)
  await seedGenerationWebUsage(services)
  clips = {
    red4: syntheticClip({ color: 'red', seconds: 4 }),
    blue4: syntheticClip({ color: 'blue', seconds: 4 }),
  }
})

test.afterEach(() => {
  services.simulator.setCredentialStatus(services.namespace, 'vendor-seedance', 'active')
  resetSegmentReviewScenario(services)
})

test.afterAll(async () => {
  await services?.close()
})

test('JM-011 刷新恢复待核对、原授权查单成功、停止持久化且完成段可下载', async ({ page }) => {
  test.setTimeout(240_000)
  await runRecoveryWebScenario(page, services)
})

test('JM-012 单段重做预览消耗与版本关系、只替换指定段、失败保留旧片且历史不回当前', async ({ page }) => {
  test.setTimeout(240_000)
  await runRemakeWebScenario(page, services, clips)
})

test('JM-011 只读成员可预览重做与下载当前成片，但不能确认重做或产生其他写请求', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const taskId = await createGenerationTaskViaApi(services, {
    name: 'JM-011 只读成员重做预览',
    profileKey: WEB_GEN_PROFILE,
    segments: [
      { text: LINE, duration: 5 },
      { text: LINE, duration: 6 },
    ],
  })
  const attempt = await submitGenerationViaApi(services, taskId, 1, 'web-jm011-viewer-1')
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.versionNumber, 1)
  assert.ok(attempt.artifact)
  seedGeneratedArtifact(services, attempt)
  await loginNarration(page, services, services.viewerEmail)
  await openNarrationPage(page, services, false)
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-generation-panel')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('narration-generation-readonly')).toContainText('只读成员')
  await expect(page.getByTestId('narration-generation-replace-1')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-download-1')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-remake-preview-1')).toBeEnabled()
  const preview = await previewRemakeThroughUi(page, taskId, 1)
  assert.equal(preview.eligible, false)
  assert.ok(preview.blockers.length > 0)
  await expect(page.getByTestId('narration-remake-preview-1')).toBeVisible()
  await expect(page.getByTestId('narration-remake-preview-1')).toHaveAttribute('data-eligible', 'false')
  await expect(page.getByTestId('narration-remake-blockers-1')).toBeVisible()
  await expect(page.getByTestId('narration-remake-confirm-1')).toBeDisabled()
  await expect(page.getByTestId('narration-remake-cancel-1')).toBeEnabled()
  const download = await downloadSegmentThroughUi(page, 1)
  assert.equal(download.suggestedFilename, 'segment-1-v1.mp4')
  assert.equal(sha256Hex(download.bytes), attempt.artifact!.digest)
  const writes = traffic.requests.filter(
    (request) =>
      request.url.includes('/api/workbench/') &&
      request.method !== 'GET' &&
      !new URL(request.url).pathname.endsWith('/read-grants'),
  )
  expect(writes).toEqual([])
  await jm011Screenshot(page, '06-viewer-preview-download.png')
  await finishWebAudit(page, traffic, services, blocked)
})

test('JM-PROGRESS 口播原单自动完成、保留草稿并按版本打开成片', async ({ page }, info) => {
  const { verifyProgress } = await import('./support/jm-progress.mts')
  await verifyProgress(page, services, info)
})

for (const mode of ['tour', 'remake'] as const)
  test('JM-PROGRESS 进度更新 ' + mode, async ({ page }, info) => {
    const { progressMode } = await import('./support/jm-progress.mts')
    await progressMode(page, services, mode, info)
  })

for (const scenario of ['visibility', 'reconnect', 'windows', 'revoked', 'lost', 'viewer'] as const)
  test('JM-PROGRESS 恢复 ' + scenario, async ({ page }) => {
    const checks = await import('./support/jm-progress-recovery.mts')
    await checks[scenario](page, services)
  })
