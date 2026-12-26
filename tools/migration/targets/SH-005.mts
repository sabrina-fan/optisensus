import { runAdapter } from '../adapter.mts'
import { adapterForWorkbench } from '../../../apps/api/src/workflows/adapters/registry.ts'
import {
  parseRunInputs,
  parseWorkflowDefinition,
} from '../../../apps/api/src/workflows/workflow-definition.ts'
import { requireAcyclic } from '../../../apps/api/src/workflows/workflow-graph.ts'
import { resumeResetIds, runStatusOf } from '../../../apps/api/src/workflows/workflow-state.ts'
import {
  WorkflowError,
  type WorkflowKind,
  type WorkflowStepRecord,
  type WorkflowStepStatus,
} from '../../../apps/api/src/workflows/types.ts'

type Input = {
  workbench: string
  kind: WorkflowKind
  steps: [string, string, string[], 'confirm'?][]
  states: WorkflowStepStatus[]
  inputs: Record<string, unknown>
}

await runAdapter(({ workbench, kind, steps, states, inputs }: Input) => {
  const adapter = adapterForWorkbench(workbench)
  if (!adapter || states.length !== steps.length) throw new Error('工作台或步骤状态无效')
  try {
    const definition = parseWorkflowDefinition(
      {
        kind,
        inputs: [{ name: 'source', type: 'media-source' }],
        steps: steps.map(([id, action, dependsOn, type = 'execute']) => ({
          id,
          title: id,
          type,
          action,
          dependsOn,
          requires: type === 'execute' ? ['source'] : [],
        })),
      },
      adapter,
    )
    const order = requireAcyclic(definition)
    parseRunInputs(definition, inputs)
    const records = definition.steps.map((step, index): WorkflowStepRecord => {
      const status = states[index]
      if (!status) throw new Error('步骤缺少状态')
      return {
        id: step.id,
        stepId: step.id,
        title: step.title,
        stepType: step.type,
        dependsOnJson: step.dependsOn,
        requiresJson: step.requires,
        status,
        runId: 'run',
        attempt: 0,
        taskId: null,
        taskStatus: null,
        outputJson: null,
        errorJson: null,
        decisionJson: null,
        attemptsJson: [],
        startedAt: null,
        completedAt: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      }
    })
    return { order, status: runStatusOf(records), reset: resumeResetIds(records) }
  } catch (error) {
    if (
      error instanceof WorkflowError &&
      ['WORKFLOW_CYCLE', 'WORKFLOW_INPUT_MISSING', 'WORKFLOW_KIND_MISMATCH'].includes(error.code)
    )
      return { error: error.code }
    throw error
  }
})
