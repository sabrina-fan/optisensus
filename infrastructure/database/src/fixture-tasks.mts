type Row = Record<string, unknown>

type TaskSeed = {
  label: string
  workspaceId: string
  ownerNamespace: (workbench: string) => string
}

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const UPDATED_AT = '2026-01-01T00:00:00.000Z'
const EXPIRES_AT = '2030-01-01T00:00:00.000Z'

function taskRow(seed: TaskSeed, taskId: string, ownerNamespace: string): Row {
  const projectId = `project-${seed.label}-ic`
  return {
    id: taskId,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    projectId,
    workbench: 'ic',
    taskKind: 'node_frame',
    operation: 'media.frame',
    intentKey: `fixture-${seed.label}-intent`,
    createdByUserId: `user-${seed.label}`,
    traceId: `trace-${seed.label}-fixture`,
    requestDigest: '6'.repeat(64),
    requestJson: { output: { format: 'png', sizing: { mode: 'box', maxWidth: 1920, maxHeight: 1080 } } },
    status: 'ready',
    approvalStatus: 'approved',
    requiresApproval: false,
    cancelRequested: false,
    cancelState: null,
    progress: 0,
    submissionUnknown: false,
    executionId: null,
    executionStatus: null,
    usageId: null,
    outputJson: null,
    errorJson: null,
    retryPolicy: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0, retryOn: ['RATE_LIMITED'] },
    localAttempts: 0,
    lastPlatformSeq: 0,
    authorizationState: 'active',
    authorizationExpiresAt: EXPIRES_AT,
    sourceAssetId: `asset-${seed.label}-ic`,
    sourceVersionId: `av-${seed.label}-ic-1`,
    sourceSha256: '1'.repeat(64),
    sourceByteSize: BigInt(24),
    sourceObjectVersion: 'v1',
    version: 1,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    terminalAt: null,
    leaseOwner: null,
    leaseToken: null,
    leaseExpiresAt: null,
    executionReboundAt: null,
  }
}

function intentRow(seed: TaskSeed, taskId: string, ownerNamespace: string): Row {
  return {
    id: `task-intent-${seed.label}-ic-node`,
    taskId,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    projectId: `project-${seed.label}-ic`,
    workbench: 'ic',
    operation: 'media.frame',
    intentKey: `fixture-${seed.label}-intent`,
    requestDigest: '6'.repeat(64),
    createdAt: CREATED_AT,
  }
}

function outboxRow(seed: TaskSeed, taskId: string, ownerNamespace: string): Row {
  return {
    id: `task-outbox-${seed.label}-ic-node`,
    taskId,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    operation: 'submit',
    status: 'pending',
    attempts: 0,
    maxAttempts: 2,
    nextAttemptAt: null,
    lastErrorCode: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    completedAt: null,
  }
}

function eventRow(seed: TaskSeed, taskId: string, ownerNamespace: string): Row {
  return {
    id: `task-event-${seed.label}-ic-node-1`,
    taskId,
    workspaceId: seed.workspaceId,
    ownerNamespace,
    seq: 1,
    type: 'task.created',
    payload: { taskKind: 'node_frame', operation: 'media.frame' },
    createdAt: CREATED_AT,
  }
}

export function taskFixtureRows(seed: TaskSeed): {
  businessTasks: Row[]
  businessTaskIntents: Row[]
  businessTaskOutbox: Row[]
  businessTaskEvents: Row[]
} {
  const taskId = `task-${seed.label}-ic-node`
  const ownerNamespace = seed.ownerNamespace('ic')
  return {
    businessTasks: [taskRow(seed, taskId, ownerNamespace)],
    businessTaskIntents: [intentRow(seed, taskId, ownerNamespace)],
    businessTaskOutbox: [outboxRow(seed, taskId, ownerNamespace)],
    businessTaskEvents: [eventRow(seed, taskId, ownerNamespace)],
  }
}
