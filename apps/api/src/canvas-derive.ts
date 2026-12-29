import { cancelledWrite, reconcileCancelledWrite } from './canvas-derive-abandon.js'
import type { DeriveInput, DeriveResult } from './canvas-derive-types.js'
import { AccessError, accessFail } from './access-policy.js'
import { CanvasError, type CanvasProject } from './canvas/index.js'
import { resolveDeriveSource } from './canvas-derive-source.js'
import { frameMediaRuntime } from './canvas-frame-job.js'
import { deliver, delivered, settleDelivery, type Delivery } from './canvas-derive-delivery.js'
import { executionOf, failed, usageOf } from './canvas-derive-execution.js'
import {
  conflict,
  deriveIntent,
  ensureTask,
  withDeriveLease,
  type DeriveLease,
} from './canvas-derive-task.js'
import { TaskError } from './task-policy.js'
import { TASK_FAILURES } from './task-service-shared.js'
import type { TaskRecord } from './task-records.js'
import type { VersionLinkRecord } from './asset-records.js'

function open(input: DeriveInput) {
  const { workspaceId, ownerNamespace, workbench } = input.scope
  return input.store.open({ scope: { workspaceId, ownerNamespace, workbench }, projectId: input.canvasId })
}

function stale(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
}

function checkSource(task: TaskRecord, link: VersionLinkRecord) {
  if (
    task.sourceAssetId !== link.assetId ||
    task.sourceVersionId !== link.platformVersionId ||
    task.sourceObjectVersion !== link.platformVersionId ||
    task.sourceSha256 !== link.sha256 ||
    task.sourceByteSize !== link.byteSize
  )
    return conflict()
}

function replayFailure(task: TaskRecord): never {
  const error = task.errorJson
  const code = error && typeof error === 'object' && 'code' in error ? error.code : task.status
  if (code === 'stale') return stale()
  if (code === 'source')
    return accessFail(
      'CANVAS_DERIVE_SOURCE_INVALID',
      '画布来源媒体不存在或不可用',
      422,
      'canvas_derive_source_invalid',
    )
  return failed(code)
}

async function terminate(context: Delivery, reason: string): Promise<never> {
  const { input, lease, usage } = context
  const code = ['cancelled', 'NO_AUDIO_STREAM', 'NO_VIDEO_STREAM', 'stale', 'source'].includes(reason)
    ? reason
    : 'failed'
  await lease.update(
    {
      status: code === 'cancelled' && lease.task.executionStatus !== 'succeeded' ? 'cancelled' : 'failed',
      submissionUnknown: false,
      terminalAt: new Date(),
      errorJson: { code },
      ...(code === 'cancelled' ? cancelledWrite(context) : {}),
    },
    usage,
  )
  await reconcileCancelledWrite(input, lease)
  return replayFailure(lease.task)
}

async function stopReason(
  input: DeriveInput,
  canvas: CanvasProject,
  task: TaskRecord,
  link?: VersionLinkRecord,
) {
  if (canvas.version !== input.body.expectedVersion) return 'stale'
  if (task.cancelRequested) return 'cancelled'
  try {
    checkSource(task, link ?? (await resolveDeriveSource({ ...input, canvas })))
  } catch (error) {
    if (
      error instanceof AccessError &&
      ['CANVAS_DERIVE_SOURCE_INVALID', 'ASSET_VERSION_UNAVAILABLE'].includes(error.code)
    )
      return 'source'
    throw error
  }
  return
}

async function run(input: DeriveInput, lease: DeriveLease, link?: VersionLinkRecord): Promise<DeriveResult> {
  const { task } = lease
  const canvas = await open(input)
  const saved = await delivered(input, canvas, task)
  if (task.status === 'succeeded') return saved ?? stale()
  if (task.status === 'cancelled' && !saved) await reconcileCancelledWrite(input, lease)
  if (['cancelled', 'failed'].includes(task.status)) return replayFailure(task)
  const stop = saved ? undefined : await stopReason(input, canvas, task, link)
  const runtime = { ...frameMediaRuntime(input), body: input.body }
  const execution = await executionOf(runtime, lease, stop !== undefined)
  if (!execution) return { status: 'pending' }
  const settlement = await usageOf(runtime, lease.task, execution)
  if (!settlement) return { status: 'pending' }
  const { usage } = settlement
  return finish({ input, lease, runtime, canvas, execution, usage }, saved, stop)
}

async function finish(
  context: Delivery,
  saved: Awaited<ReturnType<typeof delivered>>,
  stop: string | undefined,
) {
  const { execution, lease, usage } = context
  const { task } = lease
  if (saved) {
    await settleDelivery(lease, usage)
    return saved
  }
  if (stop) return terminate(context, stop)
  if (execution.status === 'cancelled' || task.cancelRequested) return terminate(context, 'cancelled')
  if (execution.status === 'failed') return terminate(context, execution.error?.code ?? 'failed')
  return saveResult(context)
}

async function saveResult(context: Delivery) {
  const { lease, usage } = context
  try {
    return await deliver(context)
  } catch (error) {
    if (error instanceof CanvasError && error.code === 'CANVAS_VERSION_CONFLICT')
      return terminate(context, 'stale')
    // 计算已完成，持有或保存被明确拒绝时仍按原执行核算，不能再次投递。
    if (error instanceof AccessError && [401, 403, 409].includes(error.status)) {
      await lease.update(
        {
          status: 'failed',
          submissionUnknown: false,
          terminalAt: new Date(),
          errorJson: { code: 'delivery_denied' },
        },
        usage,
      )
    }
    throw error
  }
}

async function derive(input: DeriveInput) {
  const canvas = await open(input)
  const intent = await deriveIntent(input)
  if (!intent.task && canvas.version !== input.body.expectedVersion) return stale()
  if (intent.task) return withDeriveLease(input.tasks, intent.task, (lease) => run(input, lease))
  const link = await resolveDeriveSource({ ...input, canvas })
  const task = await ensureTask(input.tasks, intent, link)
  return withDeriveLease(input.tasks, task, (lease) => run(input, lease, link))
}

export async function deriveCanvasMedia(input: DeriveInput): Promise<DeriveResult> {
  try {
    return await derive(input)
  } catch (error) {
    if (!(error instanceof TaskError)) throw error
    const { message, status } = TASK_FAILURES[error.code]
    return accessFail(error.code, message, status, 'canvas_derive_task')
  }
}
