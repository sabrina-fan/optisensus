import type { FrameStudioService } from './frame-studio.service.js'
import { isFrameJobTask } from './frame-job-view.js'
import type { RemakeDatabaseService } from './remake-database.service.js'
import { syncFrame } from './remake-frame.js'
import { remakeFrameOutputVerifier, type RemakeOutputContext } from './remake-output.js'
import type { RemakeFrameRecord, RemakeReferenceRecord, RemakeScope, RemakeStore } from './remake-store.js'
import { validateRemakeProbe } from './remake-domain.js'
import type { ProbeResultV3 } from './mp-003-contract.js'
import { logStructured } from './observability-log.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import type { TaskRecord } from './task-records.js'
import type { TaskRuntime } from './task-service-shared.js'
import { isTerminalConflictFrozen } from './task-terminal-guard.js'
import type { TaskSnapshot } from './remake-views.js'

export type WorkerRemakeContext = {
  readonly context: RemakeOutputContext
  readonly scope: RemakeScope
  readonly store: RemakeStore
  readonly reference: RemakeReferenceRecord
  readonly probe: ProbeResultV3
  readonly frame: RemakeFrameRecord
}

export async function loadWorkerRemakeContext(
  remake: RemakeDatabaseService,
  task: TaskRecord,
  platform: PlatformAssetsClient,
): Promise<WorkerRemakeContext | null> {
  if (task.taskKind !== 'remake_frame' || task.workbench !== 'ic') return null
  const store = await remake.store()
  const scope: RemakeScope = {
    workspaceId: task.workspaceId,
    ownerNamespace: task.ownerNamespace,
    projectId: task.projectId,
    workbench: 'ic',
  }
  const frame = await store.findFrameByTaskId(scope, task.id)
  if (frame === null) return null
  const reference = await store.findReference(scope, frame.referenceId)
  if (reference === null) return null
  const checked = validateRemakeProbe(reference.probe, {
    sourceVersionId: reference.sourceVersionId,
    sourceObjectVersion: reference.sourceObjectVersion,
  })
  if (!checked.ok) {
    logStructured('warn', 'worker.remake_probe_invalid', {
      taskId: task.id,
      frameId: frame.id,
      reason: checked.reason,
    })
    return null
  }
  return {
    context: {
      platform,
      entitlement: { ownerNamespace: task.ownerNamespace },
      userId: task.createdByUserId,
    },
    scope,
    store,
    reference,
    probe: checked.probe,
    frame,
  }
}

export function workerVerifyOutput(
  studio: FrameStudioService,
  remake: WorkerRemakeContext | null,
): NonNullable<TaskRuntime['verifyOutput']> {
  if (remake !== null) {
    return remakeFrameOutputVerifier({
      context: remake.context,
      reference: remake.reference,
      probe: remake.probe,
      frame: remake.frame,
    })
  }
  return (task, execution, now) => studio.verifyAndRegisterOutput(task, execution, now)
}

type AfterReconcileInput = {
  readonly runtime: TaskRuntime
  readonly studio: FrameStudioService
  readonly remake: WorkerRemakeContext | null
  readonly task: TaskRecord
  readonly workerId: string
}

function errorNameOf(error: unknown): string {
  return error instanceof Error ? error.name : 'Unknown'
}

async function cleanupFrameJob(input: AfterReconcileInput): Promise<void> {
  const { task, runtime, studio, workerId } = input
  if (!isFrameJobTask(task)) return
  if (task.status !== 'cancelled' && !isTerminalConflictFrozen(task)) return
  try {
    await studio.recordCancellationCleanup(runtime.scope, task, runtime.gateway)
  } catch (error) {
    logStructured('warn', 'worker.frame_cleanup_failed', {
      workerId,
      taskId: task.id,
      errorName: errorNameOf(error),
    })
  }
}

async function syncRemakeFrame(input: AfterReconcileInput): Promise<void> {
  const { task, remake, workerId } = input
  if (remake === null || remake.frame.status !== 'pending') return
  const current = await remake.store.findFrameByTaskId(remake.scope, task.id)
  if (current === null || current.status !== 'pending') return
  const snapshot: TaskSnapshot = {
    status: task.status,
    executionId: task.executionId,
    usageId: task.usageId,
    output: task.outputJson,
  }
  try {
    await syncFrame(
      {
        frameNotFound: (fields) => {
          throw new Error(`取帧记录不存在: ${fields.frameId}`)
        },
        audit: (frame) => {
          logStructured('info', 'worker.remake_frame_synced', {
            workerId,
            taskId: task.id,
            frameId: frame.id,
            status: frame.status,
            taskStatus: frame.taskStatus,
          })
        },
      },
      {
        action: 'worker_reconcile_remake_frame',
        context: remake.context,
        scope: remake.scope,
        store: remake.store,
        reference: remake.reference,
        probe: remake.probe,
        frame: current,
        snapshot,
      },
    )
  } catch (error) {
    logStructured('warn', 'worker.remake_sync_failed', {
      workerId,
      taskId: task.id,
      frameId: current.id,
      errorName: errorNameOf(error),
    })
  }
}

export async function afterWorkerReconcile(input: AfterReconcileInput): Promise<void> {
  await cleanupFrameJob(input)
  await syncRemakeFrame(input)
}
