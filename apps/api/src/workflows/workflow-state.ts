import { modelMeterOnly } from '../budget-policy.ts'
import {
  isRecord,
  type StepAttempt,
  type StepDecision,
  type WorkflowDefinition,
  type WorkflowRecord,
  type WorkflowRunRecord,
  type WorkflowStatus,
  type WorkflowStepRecord,
  type WorkflowVersionRecord,
} from './types.ts'
import { dependentIds, topologicalOrder } from './workflow-graph.ts'

export function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

export function runStatusOf(steps: readonly { readonly status: string }[]): WorkflowStatus {
  if (steps.length === 0) return 'pending'
  if (steps.every((step) => step.status === 'succeeded')) return 'succeeded'
  if (steps.some((step) => step.status === 'failed')) return 'failed'
  if (steps.some((step) => step.status === 'waiting_confirmation')) return 'waiting_confirmation'
  if (steps.some((step) => step.status === 'running')) return 'waiting'
  if (steps.some((step) => step.status === 'pending')) return 'running'
  return 'succeeded'
}

export function resumeResetIds(steps: readonly WorkflowStepRecord[]): string[] {
  const failed = steps.filter((step) => step.status === 'failed').map((step) => step.stepId)
  if (failed.length === 0) return []
  const nodes = steps.map((step) => ({
    stepId: step.stepId,
    dependsOn: stringList(step.dependsOnJson),
  }))
  const dependents = dependentIds(nodes, failed)
  const reset = new Set<string>(failed)
  for (const step of steps) {
    if (dependents.has(step.stepId) && step.status !== 'succeeded') reset.add(step.stepId)
  }
  return steps.filter((step) => reset.has(step.stepId)).map((step) => step.stepId)
}

function attemptsOf(value: unknown): StepAttempt[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is StepAttempt => isRecord(item) && typeof item.attempt === 'number')
}

function decisionOf(value: unknown): StepDecision | null {
  if (!isRecord(value)) return null
  return value.decision === 'approve' || value.decision === 'reject' ? (value as StepDecision) : null
}

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString()
}

function stepView(step: WorkflowStepRecord, action: string): Record<string, unknown> {
  return {
    stepId: step.stepId,
    title: step.title,
    type: step.stepType,
    action,
    dependsOn: stringList(step.dependsOnJson),
    requires: stringList(step.requiresJson),
    status: step.status,
    attempt: step.attempt,
    taskId: step.taskId,
    taskStatus: step.taskStatus,
    output: step.outputJson,
    error: step.errorJson,
    decision: decisionOf(step.decisionJson),
    attempts: attemptsOf(step.attemptsJson),
    startedAt: iso(step.startedAt),
    completedAt: iso(step.completedAt),
  }
}

export function runView(
  run: WorkflowRunRecord,
  steps: readonly WorkflowStepRecord[],
  definition: WorkflowDefinition,
): Record<string, unknown> {
  const order = new Map(definition.steps.map((step, index) => [step.id, index]))
  const actions = new Map(definition.steps.map((step) => [step.id, step.action]))
  const ordered = [...steps].sort(
    (left, right) =>
      (order.get(left.stepId) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(right.stepId) ?? Number.MAX_SAFE_INTEGER) || left.stepId.localeCompare(right.stepId),
  )
  const progress = {
    total: ordered.length,
    succeeded: ordered.filter((step) => step.status === 'succeeded').length,
    running: ordered.filter((step) => step.status === 'running').length,
    waitingConfirmation: ordered.filter((step) => step.status === 'waiting_confirmation').length,
    pending: ordered.filter((step) => step.status === 'pending').length,
    failed: ordered.filter((step) => step.status === 'failed').length,
  }
  return {
    ...(modelMeterOnly(run.workbench) && { meterOnly: true }),
    runId: run.id,
    workflowId: run.workflowId,
    workflowVersion: run.workflowVersion,
    name: run.name,
    kind: run.kind,
    workbench: run.workbench,
    status: run.status,
    inputs: run.inputsJson,
    progress,
    steps: ordered.map((step) => stepView(step, actions.get(step.stepId) ?? '')),
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
    completedAt: iso(run.completedAt),
  }
}

export function summaryOf(workflow: WorkflowRecord, definition: WorkflowDefinition | null) {
  return {
    workflowId: workflow.id,
    runnable: definition !== null && topologicalOrder(definition.steps).cycle === null,
    name: workflow.name,
    kind: workflow.kind,
    workbench: workflow.workbench,
    latestVersion: workflow.latestVersion,
    updatedAt: workflow.updatedAt.toISOString(),
  }
}

export function workflowView(
  workflow: WorkflowRecord,
  version: WorkflowVersionRecord,
  definition: WorkflowDefinition,
): Record<string, unknown> {
  return {
    ...summaryOf(workflow, definition),
    definition,
    definitionHash: version.definitionHash,
    createdAt: workflow.createdAt.toISOString(),
  }
}
