type WorkflowInputSpec = {
  name: string
  type: 'media-source' | 'text'
}

type WorkflowStepDefinition = {
  id: string
  title: string
  type: 'execute' | 'confirm'
  action: string
  dependsOn: string[]
  requires: string[]
}

export type WorkflowDefinition = {
  kind: string
  inputs: WorkflowInputSpec[]
  steps: WorkflowStepDefinition[]
}

export type WorkflowSample = {
  workbench: string
  kind: string
  label: string
  title: string
  description: string
  name: string
  definition: WorkflowDefinition
  inputs: Record<string, unknown>
}

type WorkflowSummary = {
  workflowId: string
  name: string
  kind: string
  workbench: string
  latestVersion: number
  updatedAt: string
}

export type WorkflowCreated = WorkflowSummary & {
  definition: WorkflowDefinition
  definitionHash: string
  createdAt: string
}

export type WorkflowStepStatus = 'pending' | 'running' | 'waiting_confirmation' | 'succeeded' | 'failed'

export type StepAttempt = {
  attempt: number
  taskId: string | null
  status: string
  taskStatus?: string
  output?: unknown
  error?: unknown
  startedAt: string
  completedAt: string | null
}

type StepDecision = {
  decision: 'approve' | 'reject'
  decidedBy: string
  decidedAt: string
}

export type WorkflowStep = {
  stepId: string
  title: string
  type: 'execute' | 'confirm'
  action: string
  dependsOn: string[]
  requires: string[]
  status: WorkflowStepStatus
  attempt: number
  taskId: string | null
  taskStatus: string | null
  output: unknown
  error: unknown
  decision: StepDecision | null
  attempts: StepAttempt[]
  startedAt: string | null
  completedAt: string | null
}

export type WorkflowProgress = {
  total: number
  succeeded: number
  running: number
  waitingConfirmation: number
  pending: number
  failed: number
}

export type WorkflowRun = {
  meterOnly?: boolean
  runId: string
  workflowId: string
  workflowVersion: number
  name: string
  kind: string
  workbench: string
  status: string
  inputs: Record<string, unknown>
  progress: WorkflowProgress
  steps: WorkflowStep[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type WorkflowRejection = {
  title: string
  code: string
  message: string
}

export function cyclicDefinition(definition: WorkflowDefinition): WorkflowDefinition {
  const last = definition.steps.at(-1)
  if (!last) return definition
  return {
    ...definition,
    steps: definition.steps.map((step, index) => (index === 0 ? { ...step, dependsOn: [last.id] } : step)),
  }
}
