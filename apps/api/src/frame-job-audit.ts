import type { FrameJobView } from './frame-job-view.js'
import type { ObservabilityRecorder } from './observability-recorder.js'
import type { TaskRecord, TaskScope } from './task-records.js'

export type FrameJobContext = {
  readonly scope: TaskScope
  readonly userId: string
  readonly workbench: string
  readonly projectVersion: number
}

export type FrameJobAudit = {
  readonly job: FrameJobView
  readonly started: number
  readonly replayed?: boolean
}

function jobSummary(job: FrameJobView): Record<string, unknown> {
  return {
    taskKind: job.taskKind,
    operation: job.operation,
    status: job.status,
    progress: job.progress,
    executionStatus: job.executionStatus,
    executionId: job.executionId,
    usageId: job.usageId,
    cancelRequested: job.cancelRequested,
    authorizationState: job.source.authorizationState,
  }
}

export async function recordJobAudit(
  observability: ObservabilityRecorder,
  context: FrameJobContext,
  action: string,
  task: TaskRecord,
  audit: FrameJobAudit,
): Promise<void> {
  await observability.record({
    scope: {
      workspaceId: task.workspaceId,
      ownerNamespace: task.ownerNamespace,
      workbench: task.workbench,
      projectId: task.projectId,
    },
    traceId: task.traceId,
    category: 'audit',
    action,
    outcome: 'ok',
    actorId: context.userId,
    resourceType: 'task',
    resourceId: task.id,
    resourceVersion: task.version,
    requestDigest: task.requestDigest,
    resultSummary: {
      ...jobSummary(audit.job),
      ...(audit.replayed === undefined ? {} : { replayed: audit.replayed }),
    },
    durationMs: Date.now() - audit.started,
  })
}
