import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  clickReconcile,
  evidenceKindsOf,
  expectOutboxItem,
  expectRecon,
  expectReservationRow,
  jobCard,
} from './frame-jobs-web-common.mts'
import type { FrameNetworkWatch } from './frame-jobs-web-fixtures.mts'
import { DURATION, FEE, type FrameWebServices } from './frame-jobs-web-services.mts'

export async function assertComposerMeta(page: Page): Promise<void> {
  await expect(page.getByTestId('frame-jobs-project-revision')).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('frame-project-revision')).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('frame-jobs-permission')).toHaveAttribute('data-can-write', 'true')
  const player = page.getByTestId('frame-player-version')
  await expect(player).toHaveAttribute('data-version-id', 'cfr-a-v1')
  await expect(player).toHaveAttribute('data-marker', 'CFR-A-SAMPLE-V1')
  await expect(player).toContainText('cfr-a-sample.webm')
  const requestPoint = page.getByTestId('frame-request-point')
  await expect(requestPoint).toHaveAttribute('data-pts', '9000')
  await expect(requestPoint).toHaveAttribute('data-time-base', '1/12000')
  await expect(requestPoint).toContainText('750 ms')
  await expect(page.getByTestId('frame-frame-mapping')).toContainText('帧 18')
  await expect(page.getByTestId('frame-frame-mapping')).toContainText('8640')
  await expect(page.getByTestId('frame-actual-frame-time')).toContainText('720 ms')
  await expect(page.getByTestId('frame-output-spec')).toContainText('JPEG')
  await expect(page.getByTestId('frame-output-spec')).toContainText('1280')
  await expect(page.getByTestId('frame-output-spec')).toContainText('88')
  await expect(page.getByTestId('frame-draft-version-summary')).toContainText('cfr-a-v1')
}

export async function assertAttachmentBlocks(page: Page, watch: FrameNetworkWatch): Promise<void> {
  const count = page.getByTestId('frame-attachment-count')
  await expect(count).toHaveAttribute('data-count', '2')
  await expect(page.getByTestId('frame-attachment-item')).toHaveCount(2)
  await expect(page.getByTestId('frame-attach-submit')).toBeEnabled()
  await page.getByTestId('frame-add-existing').click()
  await expect(count).toHaveAttribute('data-count', '3')
  await expect(page.getByTestId('frame-attachment-limit-message')).toContainText('图片已满 3 张')
  await expect(page.getByTestId('frame-attach-blocked')).toHaveAttribute('data-reason', 'attachment_limit')
  await expect(page.getByTestId('frame-attach-submit')).toBeDisabled()
  await page.getByTestId('frame-remove-attachment-existing-3').click()
  await expect(count).toHaveAttribute('data-count', '2')
  await expect(page.getByTestId('frame-attachment-limit-message')).toHaveCount(0)
  await expect(page.getByTestId('frame-attach-blocked')).toHaveCount(0)
  await expect(page.getByTestId('frame-attach-submit')).toBeEnabled()
  expect(watch.createPosts).toHaveLength(0)
}

export async function assertAuthorizationBlock(page: Page, watch: FrameNetworkWatch): Promise<void> {
  const state = page.getByTestId('frame-source-auth-state')
  await page.getByTestId('frame-auth-toggle').click()
  await expect(state).toHaveAttribute('data-valid', 'false')
  await expect(state).toContainText('已失效')
  await expect(page.getByTestId('frame-attach-blocked')).toHaveAttribute(
    'data-reason',
    'authorization_invalid',
  )
  await expect(page.getByTestId('frame-attach-submit')).toBeDisabled()
  await page.getByTestId('frame-auth-toggle').click()
  await expect(state).toHaveAttribute('data-valid', 'true')
  await expect(page.getByTestId('frame-attach-blocked')).toHaveCount(0)
  await expect(page.getByTestId('frame-attach-submit')).toBeEnabled()
  expect(watch.createPosts).toHaveLength(0)
}

export async function assertComposerV2Meta(page: Page): Promise<void> {
  await expect(page.getByTestId('frame-jobs-project-revision')).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('frame-project-revision')).toHaveAttribute('data-revision', '2')
  const player = page.getByTestId('frame-player-version')
  await expect(player).toHaveAttribute('data-version-id', 'cfr-a-v2')
  await expect(player).toHaveAttribute('data-marker', 'CFR-A-SAMPLE-V2')
  await expect(player).toContainText('cfr-a-sample.webm')
}

export async function assertSourceRows(page: Page, version: 'v1' | 'v2'): Promise<void> {
  const v2 = version === 'v2'
  const source = page.getByTestId('frame-job-source-version')
  await expect(source).toHaveAttribute('data-version-id', v2 ? 'cfr-a-v2' : 'cfr-a-v1')
  await expect(source).toHaveAttribute('data-object-version', v2 ? 'source-cfr-a-v2' : 'source-cfr-a-v1')
  await expect(source).toHaveAttribute('data-marker', v2 ? 'CFR-A-SAMPLE-V2' : 'CFR-A-SAMPLE-V1')
  await expect(page.getByTestId('frame-job-player-version')).toContainText('cfr-a-sample.webm')
  await expect(page.getByTestId('frame-job-player-version')).toContainText(
    v2 ? 'CFR-A-SAMPLE-V2' : 'CFR-A-SAMPLE-V1',
  )
  await expect(page.getByTestId('frame-job-source-digest')).toHaveAttribute(
    'data-sha256',
    (v2 ? 'c' : 'b').repeat(64),
  )
  await expect(page.getByTestId('frame-job-source-auth')).toHaveAttribute('data-state', 'active')
  const timing = page.getByTestId('frame-job-actual-frame-time')
  await expect(timing).toHaveAttribute('data-start-ms', '720')
  await expect(timing).toHaveAttribute('data-end-ms', '760')
  await expect(timing).toContainText('760 ms')
  await expect(page.getByTestId('frame-job-request-point')).toContainText('750 ms')
  await expect(page.getByTestId('frame-job-request-point')).toContainText('pts 9000')
  await expect(page.getByTestId('frame-job-mapping')).toContainText('帧 18')
  await expect(page.getByTestId('frame-job-mapping')).toContainText('[8640,')
  await expect(page.getByTestId('frame-job-mapping')).toContainText('9120)')
  await expect(page.getByTestId('frame-job-revision')).toHaveAttribute('data-revision', v2 ? '2' : '1')
  await expect(page.getByTestId('frame-job-attachments')).toContainText('已有 2 张 + 当前帧 1 张 = 3 张')
}

export function summaryTotals(summary: Record<string, unknown>): {
  settleKinds: string[]
  ledgerIds: string
  settled: Record<string, number>
} {
  const ledger = summary.ledgerEntries as { id: string; kind: string }[]
  const accounts = summary.accounts as { unit: string; settledAmount: number }[]
  const settled: Record<string, number> = {}
  for (const account of accounts) settled[account.unit] = account.settledAmount
  return {
    settleKinds: ledger.map((entry) => entry.kind).sort(),
    ledgerIds: ledger.map((entry) => entry.id).join(','),
    settled,
  }
}

export async function assertAcceptedLedger(page: Page): Promise<void> {
  const fee = await expectReservationRow(page, FEE, 'reserved')
  await expect(fee).toContainText('300')
  const duration = await expectReservationRow(page, DURATION, 'reserved')
  await expect(duration).toContainText('1000')
  const outbox = await expectOutboxItem(page, 'done')
  await expect(outbox).toContainText('尝试 1 次')
  await expectRecon(page, 'business-task', 'recorded')
  await expectRecon(page, 'platform-execution', 'recorded')
  await expectRecon(page, 'platform-attempts', 'unknown')
  await expectRecon(page, 'registration', 'unknown')
  await expectRecon(page, 'settlement', 'reserved')
  await expectRecon(page, 'attachments', '2+1=3/3')
  await expect(page.getByTestId('frame-output-absent')).toContainText('处理中，图片尚未返回登记')
}

export function assertSimulatorAccepted(
  services: FrameWebServices,
  intentKey: string,
  executionId: string,
): void {
  const submissions = services.simulator.submissionsFor(intentKey)
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0]!.status, 202)
  const execution = services.simulator.executionOf(executionId)
  assert.ok(execution, '模拟器应保留执行记录')
  assert.equal(execution.idempotencyKey, intentKey)
  const owned = [...services.simulator.executions.values()].filter(
    (entry) => entry.idempotencyKey === intentKey,
  )
  assert.equal(owned.length, 1)
}

export async function assertSucceededOutput(page: Page): Promise<void> {
  await expect(page.getByTestId('frame-job-status')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('frame-progress')).toHaveAttribute('data-progress', '100')
  const output = page.getByTestId('frame-job-output')
  await expect(output).toHaveAttribute('data-content-type', 'image/jpeg')
  await expect(output).toHaveAttribute('data-width', '1280')
  await expect(output).toHaveAttribute('data-height', '720')
  await expect(page.getByTestId('frame-output-dimensions')).toContainText('image/jpeg · 1280×720')
  await expect(page.getByTestId('frame-output-digest')).toContainText('SHA-256')
  await expect(page.getByTestId('frame-output-digest')).toHaveAttribute('data-sha256', /^[0-9a-f]{64}$/u)
  await expect(page.getByTestId('frame-output-object-version')).toContainText('← source-cfr-a-v1')
  await expect(page.getByTestId('frame-output-actual-time')).toContainText('750 ms')
  await expect(page.getByTestId('frame-output-actual-time')).toContainText('pts 9000')
  await expect(page.getByTestId('frame-output-evidence')).toHaveAttribute('data-kind', '模拟')
  await expect(page.getByTestId('frame-platform-actual-time')).toHaveAttribute('data-ms', '750')
  await expect(page.getByTestId('frame-usage-basis')).toContainText('usageId')
}

export async function assertSucceededSettlement(
  page: Page,
  services: FrameWebServices,
  jobId: string,
  expectedSettled: { fee: number; duration: number } = { fee: 360, duration: 1200 },
  expectedAttempts = 1,
): Promise<string> {
  const fee = await expectReservationRow(page, FEE, 'settled')
  await expect(fee).toContainText('300')
  await expect(fee).toContainText('360')
  const duration = await expectReservationRow(page, DURATION, 'settled')
  await expect(duration).toContainText('1200')
  const outbox = await expectOutboxItem(page, 'done')
  await expect(outbox).toContainText(`尝试 ${expectedAttempts} 次`)
  await expectRecon(page, 'business-task', 'recorded')
  await expectRecon(page, 'business-attempts', String(expectedAttempts))
  await expectRecon(page, 'platform-execution', 'recorded')
  await expectRecon(page, 'platform-attempts', 'unknown')
  await expectRecon(page, 'attachments', '2+1=3/3')
  await expectRecon(page, 'registration', 'recorded')
  await expectRecon(page, 'settlement', 'settled')
  await expect(page.getByTestId('frame-usage-evidence')).toHaveAttribute('data-kind', '模拟')
  await expect(page.getByTestId('frame-ledger-evidence')).toHaveAttribute('data-kind', '实测')
  const kinds = await evidenceKindsOf(page.getByTestId('frame-evidence-item'))
  for (const kind of ['实测', '模拟', '未知', '未涉及']) {
    assert.ok(kinds.includes(kind), `证据分级缺少 ${kind}`)
  }
  const summary = summaryTotals(await services.usageSummary(jobId))
  assert.equal(summary.settled[FEE], expectedSettled.fee)
  assert.equal(summary.settled[DURATION], expectedSettled.duration)
  assert.deepEqual(summary.settleKinds, ['reserve', 'reserve', 'settle', 'settle'])
  return summary.ledgerIds
}

export async function assertOrderedEvents(page: Page): Promise<{ count: number; lastSeq: number }> {
  const items = page.getByTestId('frame-event-item')
  const count = await items.count()
  assert.ok(count >= 2)
  const seqs = await items.evaluateAll((nodes) => nodes.map((node) => Number(node.getAttribute('data-seq'))))
  for (let index = 1; index < seqs.length; index += 1) assert.ok(seqs[index]! > seqs[index - 1]!)
  const lastSeq = seqs.at(-1)!
  await expect(page.getByTestId('frame-event-cursor')).toHaveAttribute('data-last-seq', String(lastSeq))
  assert.equal(new Set(seqs).size, seqs.length)
  return { count, lastSeq }
}

export async function assertNoExtraEffects(
  page: Page,
  services: FrameWebServices,
  intentKey: string,
  jobId: string,
  ledgerIds: string,
): Promise<void> {
  await clickReconcile(page)
  await expect(jobCard(page)).toHaveAttribute('data-status', 'succeeded')
  const summary = summaryTotals(await services.usageSummary(jobId))
  assert.equal(summary.ledgerIds, ledgerIds)
  assert.equal(services.simulator.submissionsFor(intentKey).length, 1)
  const executions = [...services.simulator.executions.values()].filter(
    (entry) => entry.idempotencyKey === intentKey,
  )
  assert.equal(executions.length, 1)
}
