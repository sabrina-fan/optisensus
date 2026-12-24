import type {
  WorkflowDefinition,
  WorkflowRecord,
  WorkflowRunRecord,
  WorkflowScope,
  WorkflowStepRecord,
  WorkflowStepStatus,
  WorkflowVersionRecord,
} from './types.ts'

export type Row = Record<string, unknown>

function dateOf(value: unknown): Date {
  if (value instanceof Date) return value
  if (typeof value === 'string') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  throw new Error('工作流记录缺少有效时间')
}

function dateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null
  return dateOf(value)
}

function numOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.trim().length > 0) return Number(value)
  throw new Error('工作流记录缺少有效数字')
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

export function workflowScopeWhere(scope: WorkflowScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.projectId,
    workbench: scope.workbench,
  }
}

export function toWorkflow(row: Row): WorkflowRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    projectId: String(row.projectId),
    workbench: String(row.workbench),
    kind: String(row.kind),
    name: String(row.name),
    latestVersion: numOf(row.latestVersion),
    createdByUserId: String(row.createdByUserId),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
  }
}

export function toVersion(row: Row): WorkflowVersionRecord {
  return {
    id: String(row.id),
    workflowId: String(row.workflowId),
    version: numOf(row.version),
    definitionJson: row.definitionJson,
    definitionHash: String(row.definitionHash),
    createdAt: dateOf(row.createdAt),
  }
}

export function toRun(row: Row): WorkflowRunRecord {
  return {
    id: String(row.id),
    workflowId: String(row.workflowId),
    workflowVersion: numOf(row.workflowVersion),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    projectId: String(row.projectId),
    workbench: String(row.workbench),
    kind: String(row.kind),
    name: String(row.name),
    definitionJson: row.definitionJson,
    inputsJson: row.inputsJson,
    status: String(row.status),
    createdByUserId: String(row.createdByUserId),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
    completedAt: dateOrNull(row.completedAt),
  }
}

export function toStep(row: Row): WorkflowStepRecord {
  return {
    id: String(row.id),
    runId: String(row.runId),
    stepId: String(row.stepId),
    title: String(row.title),
    stepType: String(row.stepType),
    dependsOnJson: row.dependsOnJson,
    requiresJson: row.requiresJson,
    status: String(row.status) as WorkflowStepStatus,
    attempt: numOf(row.attempt),
    taskId: strOrNull(row.taskId),
    taskStatus: strOrNull(row.taskStatus),
    outputJson: row.outputJson ?? null,
    errorJson: row.errorJson ?? null,
    decisionJson: row.decisionJson ?? null,
    attemptsJson: row.attemptsJson,
    startedAt: dateOrNull(row.startedAt),
    completedAt: dateOrNull(row.completedAt),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
  }
}

export type StepUpdateData = {
  status?: WorkflowStepStatus
  attempt?: number
  taskId?: string | null
  taskStatus?: string | null
  outputJson?: unknown
  errorJson?: unknown
  decisionJson?: unknown
  attemptsJson?: unknown
  startedAt?: Date | null
  completedAt?: Date | null
}

export type WorkflowCreateData = {
  readonly workflowId: string
  readonly versionId: string
  readonly scope: WorkflowScope
  readonly kind: string
  readonly name: string
  readonly userId: string
  readonly definition: WorkflowDefinition
  readonly definitionHash: string
  readonly now: Date
}

export function workflowCreateRows(input: WorkflowCreateData): { workflow: Row; version: Row } {
  const base = workflowScopeWhere(input.scope)
  return {
    workflow: {
      id: input.workflowId,
      ...base,
      kind: input.kind,
      name: input.name,
      latestVersion: 1,
      createdByUserId: input.userId,
      createdAt: input.now,
      updatedAt: input.now,
    },
    version: {
      id: input.versionId,
      workflowId: input.workflowId,
      ...base,
      version: 1,
      definitionJson: input.definition,
      definitionHash: input.definitionHash,
      createdByUserId: input.userId,
      createdAt: input.now,
    },
  }
}

export type RunCreateData = {
  readonly runId: string
  readonly workflowId: string
  readonly workflowVersion: number
  readonly scope: WorkflowScope
  readonly kind: string
  readonly name: string
  readonly userId: string
  readonly definition: WorkflowDefinition
  readonly inputs: unknown
  readonly now: Date
}

export function runCreateData(input: RunCreateData): Row {
  return {
    id: input.runId,
    workflowId: input.workflowId,
    workflowVersion: input.workflowVersion,
    ...workflowScopeWhere(input.scope),
    kind: input.kind,
    name: input.name,
    definitionJson: input.definition,
    inputsJson: input.inputs,
    status: 'pending',
    createdByUserId: input.userId,
    createdAt: input.now,
    updatedAt: input.now,
    completedAt: null,
  }
}

export function stepCreateData(input: {
  readonly rowId: string
  readonly runId: string
  readonly scope: WorkflowScope
  readonly definitionStep: WorkflowDefinition['steps'][number]
  readonly now: Date
}): Row {
  const step = input.definitionStep
  return {
    id: input.rowId,
    runId: input.runId,
    ...workflowScopeWhere(input.scope),
    stepId: step.id,
    title: step.title,
    stepType: step.type,
    dependsOnJson: step.dependsOn,
    requiresJson: step.requires,
    status: 'pending',
    attempt: 0,
    taskId: null,
    taskStatus: null,
    outputJson: null,
    errorJson: null,
    decisionJson: null,
    attemptsJson: [],
    startedAt: null,
    completedAt: null,
    createdAt: input.now,
    updatedAt: input.now,
  }
}
