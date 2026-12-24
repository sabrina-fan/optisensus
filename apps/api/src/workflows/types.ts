import type { TaskRequest } from '../task-policy.ts'

const WORKFLOW_KINDS = ['canvas-nodes', 'editing-approval', 'segment-review'] as const
export type WorkflowKind = (typeof WORKFLOW_KINDS)[number]

type WorkflowInputType = 'media-source' | 'text'
export type WorkflowInputSpec = {
  readonly name: string
  readonly type: WorkflowInputType
}

type WorkflowStepType = 'execute' | 'confirm'

export type WorkflowStepDefinition = {
  readonly id: string
  readonly title: string
  readonly type: WorkflowStepType
  readonly action: string
  readonly dependsOn: readonly string[]
  readonly requires: readonly string[]
}

export type WorkflowDefinition = {
  readonly kind: WorkflowKind
  readonly inputs: readonly WorkflowInputSpec[]
  readonly steps: readonly WorkflowStepDefinition[]
}

export type WorkflowRunInputs = Readonly<Record<string, unknown>>
export type MediaSource = TaskRequest['source']

export type WorkflowScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
}

export type WorkflowRoute = {
  readonly workspaceId: string
  readonly workbench: string
  readonly projectId: string
  readonly cookieHeader: string | undefined
}

export type WorkflowStatus =
  | 'pending'
  | 'running'
  | 'waiting'
  | 'waiting_confirmation'
  | 'succeeded'
  | 'failed'

export type WorkflowStepStatus = 'pending' | 'running' | 'waiting_confirmation' | 'succeeded' | 'failed'

export type StepAttempt = {
  readonly attempt: number
  readonly taskId: string | null
  readonly status: WorkflowStepStatus
  readonly taskStatus?: string
  readonly output?: unknown
  readonly error?: unknown
  readonly startedAt: string
  readonly completedAt: string | null
}

export type StepDecision = {
  readonly decision: 'approve' | 'reject'
  readonly decidedBy: string
  readonly decidedAt: string
}

export type WorkflowRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
  readonly kind: string
  readonly name: string
  readonly latestVersion: number
  readonly createdByUserId: string
  readonly createdAt: Date
  readonly updatedAt: Date
}

export type WorkflowVersionRecord = {
  readonly id: string
  readonly workflowId: string
  readonly version: number
  readonly definitionJson: unknown
  readonly definitionHash: string
  readonly createdAt: Date
}

export type WorkflowRunRecord = {
  readonly id: string
  readonly workflowId: string
  readonly workflowVersion: number
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
  readonly kind: string
  readonly name: string
  readonly definitionJson: unknown
  readonly inputsJson: unknown
  readonly status: string
  readonly createdByUserId: string
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly completedAt: Date | null
}

export type WorkflowStepRecord = {
  readonly id: string
  readonly runId: string
  readonly stepId: string
  readonly title: string
  readonly stepType: string
  readonly dependsOnJson: unknown
  readonly requiresJson: unknown
  readonly status: WorkflowStepStatus
  readonly attempt: number
  readonly taskId: string | null
  readonly taskStatus: string | null
  readonly outputJson: unknown
  readonly errorJson: unknown
  readonly decisionJson: unknown
  readonly attemptsJson: unknown
  readonly startedAt: Date | null
  readonly completedAt: Date | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

export type WorkflowErrorCode =
  | 'INVALID_INPUT'
  | 'WORKFLOW_KIND_MISMATCH'
  | 'WORKFLOW_INVALID_DEFINITION'
  | 'WORKFLOW_CYCLE'
  | 'WORKFLOW_INPUT_MISSING'
  | 'WORKFLOW_NOT_FOUND'
  | 'WORKFLOW_VERSION_CONFLICT'
  | 'WORKFLOW_RUN_NOT_FOUND'
  | 'WORKFLOW_RUN_NOT_FAILED'
  | 'WORKFLOW_STEP_NOT_WAITING'
  | 'WORKFLOW_STEP_NOT_FOUND'

export class WorkflowError extends Error {
  override readonly name = 'WorkflowError'
  readonly code: WorkflowErrorCode

  constructor(code: WorkflowErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
