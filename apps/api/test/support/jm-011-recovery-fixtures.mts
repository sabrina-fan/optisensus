import assert from 'node:assert/strict'
import { connectGeneratedClient } from '@optisensus/database'
import type { ApiResponse } from './identity-http-client.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { apiContext } from './jm-010-generation-api-checks.mts'
import {
  assertNoGenerationLeak,
  generationPath,
  type GenerationBase,
  type GenerationAttemptView,
} from './jm-010-generation-fixtures.mts'
import { jmSend } from './jm-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'

type RemakeBlockerView = { code: string; message: string }

type RemakeVersionRefView = {
  segmentIndex: number
  activeVersionId: string | null
  versionNumber: number | null
  sha256: string | null
  fileName: string | null
  byteSize: number | null
  unchanged: boolean
}

type RemakeStaleSegmentView = {
  segmentIndex: number
  composedVersionNumber: number
  activeVersionNumber: number | null
}

type RemakeCompositionView = {
  latestCompositionId: string | null
  latestVersionNumber: number | null
  latestStatus: 'current' | 'historical' | null
  latestHistoricalReason: 'segment_changed' | 'superseded' | null
  latestStaleSegments: RemakeStaleSegmentView[]
  afterStatus: 'current' | 'historical' | null
  afterHistoricalReason: 'segment_changed' | 'superseded' | null
  afterStaleSegments: RemakeStaleSegmentView[]
  becomesHistorical: boolean
}

export type RemakePreviewView = {
  taskId: string
  taskVersion: number
  segmentIndex: number
  eligible: boolean
  blockers: RemakeBlockerView[]
  currentVersion: {
    versionId: string
    versionNumber: number
    sha256: string
    fileName: string
    contentType: string
    byteSize: number
  } | null
  nextVersionNumber: number
  relation: 'replace_active_keep_history'
  otherSegments: RemakeVersionRefView[]
  plan: {
    resolution: '480p' | '720p' | '1080p'
    aspectRatio: '9:16'
    durationSec: number
    mode: 'standard' | 'draft'
    prompt: string
  } | null
  model: { profileKey: string; configVersion: number; modelId: string } | null
  cost: {
    unit: 'provider_fee_micros'
    additionalEstimatedAmount: number | null
    pricingStatus: 'configured' | 'unverified'
    pricingRuleId: string | null
    pricingRuleVersion: number | null
    ratePerSecond: number | null
    taskBudget: number
    committedAmount: number
    remainingBefore: number
    remainingAfter: number | null
    accountAvailableBefore: number | null
    accountAvailableAfter: number | null
    shortfall: number
    accountShortfall: number
  }
  composition: RemakeCompositionView | null
  previewSignature: string
}

type RemakeEnvelope = {
  status: string
  replayed?: boolean
  generation: unknown
  attempt?: GenerationAttemptView
  preview?: RemakePreviewView
}

function remakePreviewPath(
  base: Pick<GenerationBase, 'group' | 'project' | 'task'>,
  segmentIndex: number,
): string {
  return `${generationPath(base as GenerationBase, '/remake-preview')}?segmentIndex=${segmentIndex}`
}

function remakePath(base: Pick<GenerationBase, 'group' | 'project' | 'task'>): string {
  return generationPath(base as GenerationBase, '/remake')
}

export async function previewRemake(base: GenerationBase, segmentIndex: number): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', remakePreviewPath(base, segmentIndex))
}

export async function remakeGeneration(base: GenerationBase, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', remakePath(base), body)
}

export function previewOf(response: ApiResponse, expectedStatus = 200): RemakePreviewView {
  assert.equal(response.status, expectedStatus, `重做预览响应异常: ${response.text}`)
  assertNoGenerationLeak(response)
  const body = response.body as RemakeEnvelope
  assert.equal(body.status, 'ok')
  assert.ok(body.preview, '重做预览响应缺少 preview')
  return body.preview
}

export function reservedAmountOf(attempt: GenerationAttemptView): number | null {
  return (attempt as unknown as { reservedAmount?: number | null }).reservedAmount ?? null
}

export function rebaseContext<T extends Pick<GenerationBase, 'ctx'>>(
  target: T,
  env: ApiHttpTestEnvironment,
): T {
  target.ctx = apiContext(env)
  return target
}

export async function addWorkspaceMember(
  base: GenerationBase,
  label: string,
): Promise<{ account: Awaited<ReturnType<typeof createActiveAccount>>; base: GenerationBase }> {
  const account = await createActiveAccount(
    base.ctx,
    `jm011-${label}-${Date.now()}@example.test`,
    `JM011 ${label}`,
  )
  const invitationId = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    account.email,
    'member',
  )
  await acceptInvitation(base.ctx, account.cookie, invitationId)
  return {
    account,
    base: { ...base, group: { ...base.group, account } },
  }
}

type RawJmDb = {
  jmTask: {
    findUnique(args: { where: { id: string } }): Promise<Record<string, unknown> | null>
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>
  }
  $disconnect(): Promise<void>
}

export async function mutateGenerationRecord(
  env: ApiHttpTestEnvironment,
  taskId: string,
  attemptId: string,
  mutate: (record: Record<string, unknown>) => Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const jmUrl = env.space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL
  assert.ok(jmUrl, '测试环境缺少 JM 数据库连接')
  const client = (await connectGeneratedClient('business', jmUrl)) as unknown as RawJmDb
  try {
    const row = await client.jmTask.findUnique({ where: { id: taskId } })
    assert.ok(row, `未找到任务 ${taskId}`)
    const state = row.generationState
    assert.ok(state && typeof state === 'object' && !Array.isArray(state), '任务缺少生成状态')
    const records = (state as { records?: unknown }).records
    assert.ok(Array.isArray(records), '生成状态缺少记录列表')
    let mutated: Record<string, unknown> | null = null
    const nextRecords = records.map((entry) => {
      assert.ok(entry && typeof entry === 'object')
      const record = entry as Record<string, unknown>
      if (record.attemptId !== attemptId) return record
      mutated = mutate({ ...record })
      return mutated
    })
    assert.ok(mutated, `未找到生成记录 ${attemptId}`)
    const nextState = { ...(state as Record<string, unknown>), records: nextRecords }
    await client.jmTask.update({ where: { id: taskId }, data: { generationState: nextState } })
    return mutated
  } finally {
    await client.$disconnect().catch(() => undefined)
  }
}

export async function readGenerationRecord(
  env: ApiHttpTestEnvironment,
  taskId: string,
  attemptId: string,
): Promise<Record<string, unknown>> {
  const jmUrl = env.space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL
  assert.ok(jmUrl, '测试环境缺少 JM 数据库连接')
  const client = (await connectGeneratedClient('business', jmUrl)) as unknown as RawJmDb
  try {
    const row = await client.jmTask.findUnique({ where: { id: taskId } })
    assert.ok(row, `未找到任务 ${taskId}`)
    const state = row.generationState as { records?: unknown[] } | null
    assert.ok(state && Array.isArray(state.records), '任务缺少生成状态')
    const found = state.records.find(
      (entry) =>
        entry && typeof entry === 'object' && (entry as { attemptId?: unknown }).attemptId === attemptId,
    )
    assert.ok(found, `未找到持久化生成记录 ${attemptId}`)
    return found as Record<string, unknown>
  } finally {
    await client.$disconnect().catch(() => undefined)
  }
}

export async function setLegacyTaskSpent(
  env: ApiHttpTestEnvironment,
  taskId: string,
  spent: number,
): Promise<void> {
  const jmUrl = env.space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL
  assert.ok(jmUrl, '测试环境缺少 JM 数据库连接')
  const client = (await connectGeneratedClient('business', jmUrl)) as unknown as RawJmDb
  try {
    await client.jmTask.update({ where: { id: taskId }, data: { spent } })
  } finally {
    await client.$disconnect().catch(() => undefined)
  }
}
