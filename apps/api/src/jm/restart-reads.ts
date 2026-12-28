import { taskMoney } from './money.ts'
import { JmError } from './errors.js'
import { callerOf, requireReferenceTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { assertReadGrantResponse } from './read-grant.js'
import { roundHistoryView, safeRoundSegments } from './round-views.js'
import type { RoundReadGrantInput } from './restart-policy.js'
import type { JmTaskRoundRecord } from './round-types.js'
import type { JmTaskRecord } from './types.js'
import { readGrantView, type JmReadGrantView } from './views.js'

type Row = Record<string, unknown>

export type RoundListOutcome = {
  taskId: string
  roundNumber: number
  roundKey: string
  rounds: ReturnType<typeof roundHistoryView>[]
}

export async function readRoundList(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<RoundListOutcome> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  const rounds = await deps.store.roundsForTask(task.id, context.scope)
  return {
    taskId: task.id,
    roundNumber: task.roundNumber,
    roundKey: task.roundKey,
    rounds: rounds.map(roundHistoryView),
  }
}

function requiredRound(round: JmTaskRoundRecord | null): JmTaskRoundRecord {
  if (round === null) throw new JmError('JM_ROUND_NOT_FOUND', '历史轮次不存在或无权访问')
  return round
}

function recordSegmentView(raw: unknown, position: number) {
  const segment = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Row) : {}
  const safe = safeRoundSegments([raw])[0] ?? {
    index: position + 1,
    text: '',
    duration: 0,
    status: 'draft',
    cost: 0,
    file: null,
  }
  return {
    ...safe,
    prompt: typeof segment.prompt === 'string' ? segment.prompt : '',
    prompt_override: typeof segment.prompt_override === 'string' ? segment.prompt_override : null,
  }
}

function safeMediaSnapshot(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const entry = raw as Row
  return {
    file_name: typeof entry.file_name === 'string' ? entry.file_name : '',
    content_type: typeof entry.content_type === 'string' ? entry.content_type : '',
    byte_size: typeof entry.byte_size === 'number' ? entry.byte_size : 0,
    sha256: typeof entry.sha256 === 'string' ? entry.sha256 : '',
    source_library_name: typeof entry.source_library_name === 'string' ? entry.source_library_name : '',
    source_library_revision:
      typeof entry.source_library_revision === 'number' ? entry.source_library_revision : 0,
  }
}

function recordMedia(raw: unknown): {
  person: Record<string, unknown> | null
  voice: Record<string, unknown> | null
} {
  const media = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Row) : {}
  return { person: safeMediaSnapshot(media.person), voice: safeMediaSnapshot(media.voice) }
}

function safeOutputView(output: JmTaskRoundRecord['output']): Record<string, unknown> | null {
  if (output === null) return null
  return {
    composition_id: output.composition_id,
    version_number: output.version_number,
    file_name: output.file_name,
    content_type: output.content_type,
    byte_size: output.byte_size,
    sha256: output.sha256,
    created_at: output.created_at,
  }
}

function textOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function recordBaseOf(task: JmTaskRecord, round: JmTaskRoundRecord, snapshot: Row): Record<string, unknown> {
  return {
    schema_version: 'jm.generation-record.v1',
    task_id: task.id,
    round_number: round.roundNumber,
    round_key: round.roundKey,
    name: round.name,
    status: round.status,
    archived_at: round.archivedAt,
    kind: textOr(snapshot.kind, task.kind),
    script: textOr(snapshot.script, ''),
    scene: textOr(snapshot.scene, ''),
    speed: typeof snapshot.speed === 'number' ? snapshot.speed : task.speed,
    duration_source: textOr(snapshot.duration_source, 'auto'),
    expected_seconds: typeof snapshot.expected_seconds === 'number' ? snapshot.expected_seconds : null,
    shooting_mode: textOr(snapshot.shooting_mode, 'tripod'),
    wardrobe: textOr(snapshot.wardrobe, ''),
  }
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function recordOfRound(task: JmTaskRecord, round: JmTaskRoundRecord): Record<string, unknown> {
  const snapshot = round.snapshot as Row
  return {
    ...recordBaseOf(task, round, snapshot),
    budget: round.budget,
    ...taskMoney(round),
    spent: round.spent,
    authorized: round.authorized,
    library_name: typeof snapshot.library_name === 'string' ? snapshot.library_name : null,
    segments: listOf(snapshot.segments).map(recordSegmentView),
    prompt_history: listOf(snapshot.prompt_history),
    references: listOf(snapshot.references),
    media: recordMedia(snapshot.media),
    budget_requests: listOf(snapshot.budget_requests),
    output: safeOutputView(round.output),
  }
}

export async function readRoundRecord(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  roundKey: string,
): Promise<{ schemaVersion: string; fileName: string; record: Record<string, unknown> }> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  const round = requiredRound(await deps.store.roundByKey(task.id, roundKey, context.scope))
  return {
    schemaVersion: 'jm.generation-record.v1',
    fileName: `第${round.roundNumber}轮-文案与生成记录.json`,
    record: recordOfRound(task, round),
  }
}

function archivedSegmentVersionId(snapshot: JmTaskRoundRecord['snapshot'], segmentIndex: number): string {
  const versions = listOf((snapshot as Row).segment_versions)
  const matched = versions.find((entry): entry is Row => {
    return (
      typeof entry === 'object' &&
      entry !== null &&
      !Array.isArray(entry) &&
      (entry as Row).index === segmentIndex - 1
    )
  })
  const versionId = matched?.platform_version_id
  if (typeof versionId !== 'string' || versionId.length === 0) {
    throw new JmError('JM_SEGMENT_VERSION_NOT_FOUND', '该轮次没有可下载的分段视频')
  }
  return versionId
}

function roundVersionIdFor(round: JmTaskRoundRecord, input: RoundReadGrantInput): string {
  if (input.kind === 'full_video') {
    const versionId = round.output?.platform_version_id
    if (typeof versionId !== 'string' || versionId.length === 0) {
      throw new JmError('JM_ROUND_NOT_FOUND', '该轮次没有可下载的完整视频')
    }
    return versionId
  }
  if (input.segmentIndex === null) {
    throw new JmError('INVALID_JM_INPUT', '历史分段编号无效')
  }
  return archivedSegmentVersionId(round.snapshot, input.segmentIndex)
}

export async function issueRoundReadGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  roundKey: string,
  input: RoundReadGrantInput,
): Promise<JmReadGrantView> {
  const task = await requireReferenceTask(deps.store, taskId, context.scope)
  const round = requiredRound(await deps.store.roundByKey(task.id, roundKey, context.scope))
  const versionId = roundVersionIdFor(round, input)
  const grant = await deps.platform.issueReadGrant(callerOf(context), versionId, input.purpose)
  assertReadGrantResponse({ grant, versionId, purpose: input.purpose, code: 'platform_grant_mismatch' })
  if (grant.url.length === 0) {
    throw new JmError('JM_STATE_INCONSISTENT', '中台响应异常，请稍后重试')
  }
  return readGrantView(grant, input.purpose)
}
