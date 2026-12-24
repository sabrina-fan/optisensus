import type { WorkbenchKind } from '../../access-policy.ts'
import type { OutputSpec, SelectionPolicy } from '../../mp-003-contract.ts'
import type { WorkflowDefinition, WorkflowKind } from '../types.ts'

export type StepRecipe = {
  readonly taskKind: string
  readonly selection: SelectionPolicy
  readonly output: OutputSpec
  readonly write: {
    readonly contentType: 'image/jpeg' | 'image/png'
    readonly maxBytes: number
  }
}

export type WorkflowAdapter = {
  readonly workbench: WorkbenchKind
  readonly kind: WorkflowKind
  readonly label: string
  readonly title: string
  readonly description: string
  readonly executeActions: Readonly<Record<string, StepRecipe>>
  readonly confirmActions: readonly string[]
  readonly sample: {
    readonly name: string
    readonly definition: WorkflowDefinition
  }
}

export function stepRecipe(input: {
  readonly taskKind: string
  readonly selection: SelectionPolicy
  readonly output: OutputSpec
  readonly maxBytes: number
}): StepRecipe {
  return {
    taskKind: input.taskKind,
    selection: input.selection,
    output: input.output,
    write: {
      contentType: input.output.format === 'png' ? 'image/png' : 'image/jpeg',
      maxBytes: input.maxBytes,
    },
  }
}
