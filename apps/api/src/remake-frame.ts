import { randomUUID } from 'node:crypto'
import type { AccessResult } from './access-policy.js'
import type { AssetContext } from './asset-kernel.js'
import type { ProbeResultV3 } from './mp-003-contract.js'
import type { PreviewTimeMapping } from './mp-003-preview.js'
import {
  REMAKE_MAX_OUTPUT_BYTES,
  REMAKE_OUTPUT_CONTENT_TYPE,
  mapRemakeTime,
  parseRemakeFrameBody,
  validateRemakeOutput,
  type RemakeOutputResult,
} from './remake-domain.js'
import type { RemakeRoute, RemakeRuntime } from './remake-runtime.js'
import { verifyLockedSource } from './remake-source.js'
import type {
  RemakeFramePatch,
  RemakeFrameRecord,
  RemakeReferenceRecord,
  RemakeScope,
  RemakeStore,
} from './remake-store.js'
import { frameView, scopeOf, type TaskSnapshot } from './remake-views.js'

const RETRY_POLICY = {
  maxAttempts: 3,
  baseDelayMs: 0,
  maxDelayMs: 0,
  retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
} as const

type FrameCommand = {
  readonly action: string
  readonly context: AssetContext
  readonly store: RemakeStore
  readonly scope: RemakeScope
  readonly reference: RemakeReferenceRecord
  readonly probe: ProbeResultV3
}

type FrameReplayInput = {
  readonly command: FrameCommand
  readonly frame: RemakeFrameRecord
  readonly mapping: PreviewTimeMapping
  readonly requestKey: string
}

export type SyncFrameInput = {
  readonly action: string
  readonly context: AssetContext
  readonly store: RemakeStore
  readonly reference: RemakeReferenceRecord
  readonly probe: ProbeResultV3
  readonly frame: RemakeFrameRecord
  readonly snapshot: TaskSnapshot
}

type FramePatchOverrides = Pick<RemakeFramePatch, 'status' | 'resultJson' | 'errorJson' | 'verifiedAt'>

function framePatch(input: SyncFrameInput, overrides: FramePatchOverrides): RemakeFramePatch {
  return {
    taskStatus: input.snapshot.status,
    executionId: input.snapshot.executionId ?? input.frame.executionId,
    usageId: input.snapshot.usageId ?? input.frame.usageId,
    ...overrides,
  }
}

function checkedFrameOutput(input: SyncFrameInput): RemakeOutputResult {
  const mapped = mapRemakeTime(input.probe, input.frame.requestedTime)
  if (!mapped.ok) return { ok: false, reason: mapped.code.toLowerCase() }
  return validateRemakeOutput(input.snapshot.output, {
    source: {
      sourceVersionId: input.reference.sourceVersionId,
      sourceObjectVersion: input.reference.sourceObjectVersion,
      sourceSha256: input.reference.sha256,
      sourceByteSize: input.reference.byteSize,
      probe: input.probe,
    },
    mapping: mapped.mapping,
  })
}

async function applyFramePatch(
  runtime: RemakeRuntime,
  input: SyncFrameInput,
  patch: RemakeFramePatch,
  now: Date,
): Promise<RemakeFrameRecord> {
  const updated = await input.store.updatePendingFrame(
    scopeOf(input.context),
    input.reference.id,
    input.frame.id,
    patch,
    now,
  )
  if (updated === null) {
    runtime.fail(
      input.action,
      input.context,
      { referenceId: input.reference.id, frameId: input.frame.id },
      {
        code: 'REMAKE_FRAME_NOT_FOUND',
        message: '取帧记录不存在或无权访问',
        status: 404,
        reason: 'frame_not_found',
      },
    )
  }
  return updated
}

function auditFrameSync(runtime: RemakeRuntime, input: SyncFrameInput, frame: RemakeFrameRecord): void {
  runtime.audit(input.action, input.context, {
    referenceId: input.reference.id,
    frameId: frame.id,
    status: frame.status,
    taskId: frame.taskId,
  })
}

async function syncSucceededFrame(
  runtime: RemakeRuntime,
  input: SyncFrameInput,
  now: Date,
): Promise<RemakeFrameRecord> {
  const checked = checkedFrameOutput(input)
  if (checked.ok) {
    const patch = framePatch(input, {
      status: 'ready',
      resultJson: checked.basis,
      errorJson: null,
      verifiedAt: now.toISOString(),
    })
    const updated = await applyFramePatch(runtime, input, patch, now)
    auditFrameSync(runtime, input, updated)
    return updated
  }
  const rejected = await applyFramePatch(
    runtime,
    input,
    framePatch(input, {
      status: 'rejected',
      resultJson: null,
      errorJson: {
        code: 'REMAKE_FRAME_OUTPUT_INVALID',
        message: '取帧结果校验失败，未生成依据',
        reason: checked.reason,
      },
      verifiedAt: null,
    }),
    now,
  )
  auditFrameSync(runtime, input, rejected)
  return rejected
}

async function syncFailedFrame(
  runtime: RemakeRuntime,
  input: SyncFrameInput,
  now: Date,
): Promise<RemakeFrameRecord> {
  const rejected = await applyFramePatch(
    runtime,
    input,
    framePatch(input, {
      status: 'rejected',
      resultJson: null,
      errorJson: {
        code: 'REMAKE_FRAME_TASK_FAILED',
        message: '取帧任务未完成，未生成依据',
        reason: input.snapshot.status,
      },
      verifiedAt: null,
    }),
    now,
  )
  auditFrameSync(runtime, input, rejected)
  return rejected
}

export async function syncFrame(runtime: RemakeRuntime, input: SyncFrameInput): Promise<RemakeFrameRecord> {
  const now = new Date()
  if (input.snapshot.status === 'succeeded') return syncSucceededFrame(runtime, input, now)
  if (input.snapshot.status === 'failed' || input.snapshot.status === 'cancelled') {
    return syncFailedFrame(runtime, input, now)
  }
  return applyFramePatch(
    runtime,
    input,
    framePatch(input, { status: 'pending', resultJson: null, errorJson: null, verifiedAt: null }),
    now,
  )
}

function requireFrameMapping(
  runtime: RemakeRuntime,
  command: FrameCommand,
  timeSeconds: string | number,
): PreviewTimeMapping {
  const mapped = mapRemakeTime(command.probe, timeSeconds)
  if (!mapped.ok) {
    runtime.fail(
      command.action,
      command.context,
      { referenceId: command.reference.id },
      {
        code: mapped.code,
        message:
          mapped.code === 'REMAKE_TIME_OUT_OF_RANGE'
            ? '指定时间点超出参考片可判定范围'
            : '指定时间点格式无效',
        status: mapped.status,
        reason: mapped.reason,
      },
    )
  }
  return mapped.mapping
}

function frameTaskBody(
  command: FrameCommand,
  mapping: PreviewTimeMapping,
  intentKey: string,
): Record<string, unknown> {
  const reference = command.reference
  return {
    contractVersion: '0.2.0',
    intentKey,
    taskKind: 'remake_frame',
    operation: 'media.frame',
    source: {
      assetId: reference.assetId,
      versionId: reference.sourceVersionId,
      sha256: reference.sha256,
      byteSize: reference.byteSize,
      objectVersion: reference.sourceObjectVersion,
      authorizationExpiresAt: new Date(Date.now() + 300_000).toISOString(),
      width: command.probe.width,
      height: command.probe.height,
    },
    selection: mapping.selection,
    output: { format: 'png', sizing: { mode: 'source' } },
    write: { contentType: REMAKE_OUTPUT_CONTENT_TYPE, maxBytes: REMAKE_MAX_OUTPUT_BYTES },
    retryPolicy: RETRY_POLICY,
    requiresApproval: false,
  }
}

function replayFrameOrConflict(runtime: RemakeRuntime, input: FrameReplayInput): AccessResult {
  const { command, frame, mapping, requestKey } = input
  if (frame.requestedTime !== mapping.requestedSeconds) {
    runtime.fail(
      command.action,
      command.context,
      { referenceId: command.reference.id, requestKey },
      {
        code: 'REMAKE_REQUEST_CONFLICT',
        message: '请求键已用于其他时间点，请使用新的请求键',
        status: 409,
        reason: 'request_key_conflict',
      },
    )
  }
  return {
    status: 200,
    body: { status: 'ok', replayed: true, frame: frameView(frame) },
  }
}

async function submitFrame(
  runtime: RemakeRuntime,
  route: RemakeRoute,
  command: FrameCommand,
  mapping: PreviewTimeMapping,
  requestKey: string,
) {
  const frameId = `rfb_${randomUUID()}`
  const intentKey = `remake-frame-${command.reference.id}-${requestKey}`
  const taskBody = frameTaskBody(command, mapping, intentKey)
  const createdTask = await runtime.tasks.createTask(route, taskBody)
  const initialTask = runtime.taskSnapshot(createdTask, 201, command.action, command.context)
  const now = new Date().toISOString()
  return command.store.createFrame({
    id: frameId,
    referenceId: command.reference.id,
    ...command.scope,
    requestKey,
    requestedTime: mapping.requestedSeconds,
    selectionJson: {
      selection: mapping.selection,
      requestedSeconds: mapping.requestedSeconds,
      pointSeconds: mapping.pointSeconds,
      durationSeconds: mapping.durationSeconds,
      timeBase: mapping.timeBase,
    },
    requestJson: taskBody,
    status: 'pending',
    taskId: runtime.taskIdOf(createdTask, command.action, command.context),
    intentKey,
    taskStatus: initialTask.status,
    executionId: initialTask.executionId,
    usageId: initialTask.usageId,
    resultJson: null,
    errorJson: null,
    createdByUserId: command.context.userId,
    verifiedAt: null,
    createdAt: now,
    updatedAt: now,
  })
}

async function syncCreatedFrame(
  runtime: RemakeRuntime,
  route: RemakeRoute,
  command: FrameCommand,
  frame: RemakeFrameRecord,
): Promise<AccessResult> {
  const reconciled = await runtime.tasks.reconcileTask(route, frame.taskId)
  const snapshot = runtime.taskSnapshot(reconciled, 200, command.action, command.context)
  const synced = await syncFrame(runtime, {
    action: command.action,
    context: command.context,
    store: command.store,
    reference: command.reference,
    probe: command.probe,
    frame,
    snapshot,
  })
  return { status: 201, body: { status: 'ok', replayed: false, frame: frameView(synced) } }
}

export async function createRemakeFrame(
  runtime: RemakeRuntime,
  route: RemakeRoute,
  referenceId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'create_remake_frame'
  const context = await runtime.contextOf(route, action, true)
  const input = runtime.kernel.parseBody(parseRemakeFrameBody(body), context, action)
  const store = await runtime.database.store()
  const scope = scopeOf(context)
  const reference = await runtime.requireReference(store, context, referenceId, action)
  const probe = runtime.lockedProbe(action, context, reference)
  const command: FrameCommand = { action, context, store, scope, reference, probe }
  const mapping = requireFrameMapping(runtime, command, input.timeSeconds)
  const requestKey = input.requestKey ?? `req_${randomUUID()}`
  const existing = await store.findFrameByRequestKey(scope, reference.id, requestKey)
  if (existing) {
    return replayFrameOrConflict(runtime, { command, frame: existing, mapping, requestKey })
  }
  await verifyLockedSource(runtime, action, context, reference)
  const created = await submitFrame(runtime, route, command, mapping, requestKey)
  if (!created.created) {
    return replayFrameOrConflict(runtime, { command, frame: created.record, mapping, requestKey })
  }
  return syncCreatedFrame(runtime, route, command, created.record)
}
