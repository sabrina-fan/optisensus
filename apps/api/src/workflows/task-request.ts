import type { StepRecipe } from './adapters/contract.ts'
import { MP003_CONTRACT } from '../mp-003-contract.ts'
import type { MediaSource } from './types.ts'

export function workflowTaskIntentKey(runId: string, stepId: string, attempt: number): string {
  return `wf-${runId}-${stepId}-${attempt}`
}

export function buildWorkflowTaskRequest(input: {
  readonly recipe: StepRecipe
  readonly source: MediaSource
  readonly intentKey: string
}): Record<string, unknown> {
  return {
    contractVersion: MP003_CONTRACT.version,
    intentKey: input.intentKey,
    taskKind: input.recipe.taskKind,
    operation: 'media.frame',
    source: input.source,
    selection: input.recipe.selection,
    output: input.recipe.output,
    write: input.recipe.write,
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
    requiresApproval: false,
  }
}
