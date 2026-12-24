import { editingAdapter } from './cy/editing.ts'
import { canvasAdapter } from './ic/canvas.ts'
import { segmentsAdapter } from './jm/segments.ts'
import type { WorkflowAdapter } from './contract.ts'

export const WORKFLOW_ADAPTERS: readonly WorkflowAdapter[] = [canvasAdapter, editingAdapter, segmentsAdapter]

export function adapterForWorkbench(workbench: string): WorkflowAdapter | undefined {
  return WORKFLOW_ADAPTERS.find((adapter) => adapter.workbench === workbench)
}

export function adapterForRun(input: { kind: string; workbench: string }): WorkflowAdapter {
  const adapter = WORKFLOW_ADAPTERS.find((item) => item.kind === input.kind)
  if (adapter === undefined || adapter.workbench !== input.workbench) {
    throw new Error(`工作流 ${input.kind} 缺少 ${input.workbench} 编排适配器`)
  }
  return adapter
}
