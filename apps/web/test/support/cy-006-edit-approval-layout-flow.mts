import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { editApprovalScreenshot, type EditApprovalWebServices } from './cy-006-edit-approval-web-services.mts'

const LONG = { timeout: 120000 }

type VideoState = {
  width: number
  height: number
  readyState: number
  duration: number
  error: string | null
  currentTime: number
  src: string
}

async function login(page: Page, services: EditApprovalWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openEditApprovals(page: Page, services: EditApprovalWebServices): Promise<void> {
  await login(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${services.projectId}/edit-approvals?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/edit-approvals\?workspaceId=/u)
  await expect(page.getByTestId('edit-approvals-page')).toBeVisible()
  await expect(page.getByTestId('edit-approvals-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('edit-approvals-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('edit-approvals-loading')).toHaveCount(0, { timeout: 30000 })
  await expect(page.getByTestId('edit-create-panel')).toBeVisible()
  await expect(page.getByTestId('edit-flow-count')).toHaveText('0 个流程')
  await expect(page.getByTestId('edit-detail-empty')).toBeVisible()
  await expect(page.getByTestId('edit-load-error')).toHaveCount(0)
  await editApprovalScreenshot(page, '01-create-ready.png')
}

async function cardKeys(page: Page): Promise<string[]> {
  return page
    .getByTestId('edit-candidate')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-layout-key') ?? ''))
}

async function cardIds(page: Page): Promise<string[]> {
  return page
    .getByTestId('edit-candidate')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-candidate-id') ?? ''))
}

async function assertThreeCards(page: Page): Promise<string[]> {
  const cards = page.getByTestId('edit-candidate')
  await expect(cards).toHaveCount(3)
  assert.deepEqual(await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-slot'))), [
    'A',
    'B',
    'C',
  ])
  const keys = await cardKeys(page)
  assert.equal(new Set(keys).size, 3)
  assert.ok(keys.every((key) => key.length > 0))
  return keys
}

export async function createLayoutFlow(page: Page, services: EditApprovalWebServices): Promise<void> {
  await expect(page.getByTestId('edit-options-snapshot-select')).toHaveValue(services.secondSnapshotId)
  await expect(page.getByTestId('edit-options-proposal-select')).toHaveValue(services.proposalId)
  await page.getByTestId('edit-options-snapshot-select').selectOption(services.snapshotId)
  await page.getByTestId('edit-create-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已创建审批流程', { timeout: 20000 })
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'screenshots')
  await expect(detail).toHaveAttribute('data-version', '1')
  await expect(detail).toHaveAttribute('data-mode', 'layouts')
  await expect(page.getByTestId('edit-flow-count')).toHaveText('1 个流程')
  await expect(page.getByTestId('edit-list-item')).toHaveCount(1)
  await expect(page.getByTestId('edit-approvals-empty')).toBeVisible()
  await assertThreeCards(page)
  await editApprovalScreenshot(page, '02-layout-candidates.png')
}

async function rechooseRound(
  page: Page,
  expectedRound: number,
  expectedVersion: number,
  seen: Set<string>,
): Promise<void> {
  await page.getByTestId('edit-rechoose-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText(`已换到第 ${expectedRound + 1} 轮候选。`, {
    timeout: 15000,
  })
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-version', String(expectedVersion))
  const ids = await cardIds(page)
  assert.ok(
    ids.every((id) => !seen.has(id)),
    `候选复用已查看方案: ${ids.join(',')}`,
  )
  for (const id of ids) seen.add(id)
  await assertThreeCards(page)
}

export async function rechooseUntilExhausted(page: Page): Promise<void> {
  const seen = new Set(await cardIds(page))
  await rechooseRound(page, 1, 2, seen)
  await rechooseRound(page, 2, 3, seen)
  await page.getByTestId('edit-rechoose-button').click()
  await expect(page.getByTestId('edit-error')).toContainText('EDIT_APPROVAL_RECHOOSE_EXHAUSTED', {
    timeout: 15000,
  })
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-version', '3')
  await assertThreeCards(page)
  await expect(page.getByTestId('edit-candidate-progress')).toContainText('已查看 9 套候选')
  await editApprovalScreenshot(page, '03-rechoose-exhausted.png')
}

async function videoState(page: Page, testId: string): Promise<VideoState> {
  return page.getByTestId(testId).evaluate((node) => {
    const element = node as HTMLVideoElement
    return {
      width: element.videoWidth,
      height: element.videoHeight,
      readyState: element.readyState,
      duration: element.duration,
      error: element.error?.message ?? null,
      currentTime: element.currentTime,
      src: element.currentSrc,
    }
  })
}

async function assertVideoPlayable(page: Page, testId: string, expectedSeconds: number): Promise<void> {
  const video = page.getByTestId(testId)
  await expect(video).toBeVisible()
  await expect
    .poll(async () => (await videoState(page, testId)).readyState, { timeout: LONG.timeout })
    .toBeGreaterThanOrEqual(2)
  const initial = await videoState(page, testId)
  assert.equal(initial.width, 160)
  assert.equal(initial.height, 90)
  assert.equal(initial.error, null)
  assert.ok(initial.src.length > 0, '视频应使用播放授权地址')
  assert.ok(
    Math.abs(initial.duration - expectedSeconds) < 0.5,
    `预期时长约 ${expectedSeconds} 秒，实际 ${initial.duration}`,
  )
  const start = initial.currentTime
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    await element.play()
  })
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime), {
      timeout: 15000,
    })
    .toBeGreaterThan(start + 0.05)
  await video.evaluate((node) => (node as HTMLVideoElement).pause())
}

async function assertSampleArtifact(
  page: Page,
  expectedFlowVersion: string,
  expectedSeconds: number,
): Promise<{ renderId: string; sha256: string }> {
  const sample = page.getByTestId('edit-sample-artifact')
  await expect(sample).toBeVisible()
  await expect(sample).toHaveAttribute('data-flow-version', expectedFlowVersion)
  const renderId = (await sample.getAttribute('data-render-id')) ?? ''
  const sha256 = (await sample.getAttribute('data-output-sha256')) ?? ''
  assert.match(renderId, /\S/u)
  assert.match(sha256, /^[a-f0-9]{64}$/u)
  await expect(page.getByTestId('edit-sample-verification')).toHaveAttribute('data-ok', 'true')
  await expect(page.getByTestId('edit-sample-verification')).toHaveText('核对通过（17/17 项）')
  await expect(page.getByTestId('edit-sample-trace')).toContainText('样片尚未绑定成片确认')
  await expect(page.getByTestId('edit-sample-output-sha256')).toHaveText(sha256)
  await assertVideoPlayable(page, 'edit-sample-video', expectedSeconds)
  return { renderId, sha256 }
}

export async function confirmScreenshotsAndSample(page: Page): Promise<void> {
  await page.locator('[data-testid="edit-select-layout"][data-slot="B"]').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认截图并生成样片', LONG)
  await expect(page.getByTestId('edit-error')).toHaveCount(0)
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'sample')
  await expect(detail).toHaveAttribute('data-version', '4')
  await expect(page.getByTestId('edit-candidates-panel')).toHaveAttribute('data-stage', 'sample')
  await expect(page.locator('[data-testid="edit-candidate"][data-slot="B"]')).toHaveAttribute(
    'data-locked',
    'true',
  )
  await expect(page.getByTestId('edit-candidate-locked')).toHaveCount(1)
  await expect(page.getByTestId('edit-locked-summary')).toHaveAttribute('data-digest', /^[a-f0-9]{64}$/u)
  await expect(page.getByTestId('edit-locked-summary')).toContainText('已锁定画面快照：排版 B')
  await expect(page.getByTestId('edit-approve-sample-button')).toBeEnabled()
  await expect(page.getByTestId('edit-rechoose-button')).toBeDisabled()
  await assertSampleArtifact(page, '3', 10)
  await expect(page.getByTestId('edit-approval-record')).toHaveCount(1)
  const record = page.getByTestId('edit-approval-record').first()
  await expect(record).toHaveAttribute('data-stage', 'screenshots')
  await expect(record).toHaveAttribute('data-status', 'active')
  await expect(record).toHaveAttribute('data-version', '3')
  await editApprovalScreenshot(page, '04-sample-ready.png')
}

export type FinalSnapshot = { sampleRenderId: string; finalRenderId: string }

export async function confirmSampleFinal(
  page: Page,
  services: EditApprovalWebServices,
): Promise<FinalSnapshot> {
  const sampleRenderId = (await page.getByTestId('edit-sample-artifact').getAttribute('data-render-id')) ?? ''
  const sampleSha = (await page.getByTestId('edit-sample-artifact').getAttribute('data-output-sha256')) ?? ''
  await page.getByTestId('edit-approve-sample-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认样片并生成成片', LONG)
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'final')
  await expect(detail).toHaveAttribute('data-version', '5')
  await expect(page.getByTestId('edit-sample-artifact')).toHaveAttribute('data-render-id', sampleRenderId)
  const final = page.getByTestId('edit-final-artifact')
  await expect(final).toBeVisible()
  await expect(final).toHaveAttribute('data-flow-version', '4')
  await expect(final).toHaveAttribute('data-output-sha256', sampleSha)
  await expect(final).toHaveAttribute('data-approved-by', services.userId)
  const approvalId = (await final.getAttribute('data-approval-id')) ?? ''
  const finalRenderId = (await final.getAttribute('data-render-id')) ?? ''
  assert.match(approvalId, /\S/u)
  await expect(page.getByTestId('edit-final-trace')).toContainText(`确认记录 ${approvalId}`)
  await expect(page.getByTestId('edit-final-trace')).toContainText(`审核人 ${services.userId}`)
  await expect(page.getByTestId('edit-final-verification')).toHaveAttribute('data-ok', 'true')
  await expect(page.getByTestId('edit-final-verification')).toHaveText('核对通过（17/17 项）')
  await expect(page.getByTestId('edit-final-output-sha256')).toHaveText(sampleSha)
  await assertVideoPlayable(page, 'edit-final-video', 10)
  const records = page.getByTestId('edit-approval-record')
  await expect(records).toHaveCount(2)
  await expect(records.nth(1)).toHaveAttribute('data-stage', 'sample')
  await expect(records.nth(1)).toHaveAttribute('data-status', 'active')
  await expect(records.nth(1)).toHaveAttribute('data-approval-id', approvalId)
  await expect(records.nth(1)).toHaveAttribute('data-actor', services.userId)
  await expect(page.getByTestId('edit-approve-sample-button')).toBeDisabled()
  await expect(page.getByTestId('edit-reject-button')).toBeDisabled()
  await expect(page.getByTestId('edit-revoke-button')).toBeEnabled()
  await editApprovalScreenshot(page, '05-final-approved.png')
  return { sampleRenderId, finalRenderId }
}

export async function revokeAndRelock(
  page: Page,
  services: EditApprovalWebServices,
  old: FinalSnapshot,
): Promise<void> {
  const reason = '审批人撤回确认'
  await page.getByTestId('edit-reason-input').fill(reason)
  await page.getByTestId('edit-revoke-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已撤销当前确认', LONG)
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'screenshots')
  await expect(detail).toHaveAttribute('data-version', '6')
  await expect(page.getByTestId('edit-sample-artifact')).toHaveCount(0)
  await expect(page.getByTestId('edit-final-artifact')).toHaveCount(0)
  await expect(page.getByTestId('edit-artifacts-empty')).toBeVisible()
  const records = page.getByTestId('edit-approval-record')
  await expect(records).toHaveCount(2)
  for (const status of await records.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-status')),
  )) {
    assert.equal(status, 'revoked')
  }
  await expect(page.getByTestId('edit-approval-invalidation').first()).toContainText(reason)
  await expect(page.getByTestId('edit-approval-invalidation').first()).toContainText('失效于版本 v6')
  await expect(page.getByTestId('edit-approve-sample-button')).toBeDisabled()
  await expect(page.getByTestId('edit-revoke-button')).toBeDisabled()
  await editApprovalScreenshot(page, '06-revoked.png')

  await page.locator('[data-testid="edit-select-layout"][data-slot="A"]').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认截图并生成样片', LONG)
  await expect(detail).toHaveAttribute('data-stage', 'sample')
  await expect(detail).toHaveAttribute('data-version', '7')
  const relocked = await assertSampleArtifact(page, '6', 10)
  assert.notEqual(relocked.renderId, old.sampleRenderId)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="revoked"]')).toHaveCount(2)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="active"]')).toHaveCount(1)
  await editApprovalScreenshot(page, '07-relocked-sample.png')

  await page.getByTestId('edit-approve-sample-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认样片并生成成片', LONG)
  await expect(detail).toHaveAttribute('data-stage', 'final')
  await expect(detail).toHaveAttribute('data-version', '8')
  const final = page.getByTestId('edit-final-artifact')
  await expect(final).toHaveAttribute('data-approved-by', services.userId)
  const finalRenderId = (await final.getAttribute('data-render-id')) ?? ''
  assert.notEqual(finalRenderId, old.finalRenderId)
  await assertVideoPlayable(page, 'edit-final-video', 10)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="active"]')).toHaveCount(2)
}

export async function reviseAndReject(page: Page, services: EditApprovalWebServices): Promise<void> {
  await page.getByTestId('edit-revise-snapshot-select').selectOption(services.secondSnapshotId)
  await page.getByTestId('edit-revise-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已更换版本', LONG)
  const detail = page.getByTestId('edit-detail')
  await expect(detail).toHaveAttribute('data-stage', 'screenshots')
  await expect(detail).toHaveAttribute('data-version', '9')
  await expect(page.getByTestId('edit-binding-summary')).toContainText(services.secondSnapshotId)
  await expect(page.getByTestId('edit-sample-artifact')).toHaveCount(0)
  await expect(page.getByTestId('edit-final-artifact')).toHaveCount(0)
  const records = page.getByTestId('edit-approval-record')
  await expect(records).toHaveCount(4)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="revoked"]')).toHaveCount(2)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="invalidated"]')).toHaveCount(2)
  await expect(page.getByTestId('edit-approval-invalidation').last()).toContainText('版本已更换')
  await expect(page.getByTestId('edit-approve-sample-button')).toBeDisabled()
  await assertThreeCards(page)
  await editApprovalScreenshot(page, '08-revised-version.png')

  await page.locator('[data-testid="edit-select-layout"][data-slot="C"]').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认截图并生成样片', LONG)
  await expect(detail).toHaveAttribute('data-stage', 'sample')
  await expect(detail).toHaveAttribute('data-version', '10')
  await assertSampleArtifact(page, '9', 2)

  await page.getByTestId('edit-reason-input').fill('')
  await page.getByTestId('edit-reject-button').click()
  await expect(page.getByTestId('edit-error')).toContainText('EDIT_APPROVAL_REASON_REQUIRED', {
    timeout: 15000,
  })
  await expect(detail).toHaveAttribute('data-stage', 'sample')

  const reason = '字幕节奏需要调整'
  await page.getByTestId('edit-reason-input').fill(reason)
  await page.getByTestId('edit-reject-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已退回样片确认', LONG)
  await expect(page.getByTestId('edit-error')).toHaveCount(0)
  await expect(detail).toHaveAttribute('data-stage', 'screenshots')
  await expect(detail).toHaveAttribute('data-version', '11')
  await expect(page.getByTestId('edit-sample-artifact')).toHaveCount(0)
  await expect(page.getByTestId('edit-approval-reason')).toContainText(reason)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="rejected"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="active"]')).toHaveCount(0)
  await expect(page.getByTestId('edit-approval-invalidation').last()).toContainText(`驳回：${reason}`)
  await editApprovalScreenshot(page, '09-rejected-sample.png')

  await page.locator('[data-testid="edit-select-layout"][data-slot="A"]').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认截图并生成样片', LONG)
  await expect(detail).toHaveAttribute('data-stage', 'sample')
  await expect(detail).toHaveAttribute('data-version', '12')
  await assertSampleArtifact(page, '11', 2)
  await page.getByTestId('edit-approve-sample-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已确认样片并生成成片', LONG)
  await expect(detail).toHaveAttribute('data-stage', 'final')
  await expect(detail).toHaveAttribute('data-version', '13')
  await expect(page.getByTestId('edit-final-verification')).toHaveText('核对通过（17/17 项）')
  await expect(page.getByTestId('edit-final-artifact')).toHaveAttribute('data-approved-by', services.userId)
  await assertVideoPlayable(page, 'edit-final-video', 2)
  await expect(page.locator('[data-testid="edit-approval-record"][data-status="active"]')).toHaveCount(2)
  await expect(page.getByTestId('edit-binding-summary')).toContainText(services.secondSnapshotId)
  await editApprovalScreenshot(page, '10-final-second-version.png')
}
