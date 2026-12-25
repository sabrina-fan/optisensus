import type {
  CanvasDetail,
  CanvasSummary,
  ImageWorkflowBinding,
  ImageWorkflowRun,
  WorkflowTemplateSummary,
} from '../../../../../../lib/image-workflow-types.ts'
import { configNodesOf } from './image-format.ts'

export function firstTemplateId(templates: WorkflowTemplateSummary[]): string {
  const first = templates.at(0)
  return first ? first.templateId : ''
}

export function initialCanvasId(canvasDetail: CanvasDetail | null, canvases: CanvasSummary[]): string {
  const canvas = canvasDetail ?? canvases.at(0)
  return canvas ? canvas.id : ''
}

export function initialNodeId(canvasDetail: CanvasDetail | null): string {
  const first = configNodesOf(canvasDetail).at(0)
  return first ? first.nodeId : ''
}

export function firstBindingId(bindings: ImageWorkflowBinding[]): string | null {
  const first = bindings.at(0)
  return first ? first.bindingId : null
}

export function firstRunId(runs: ImageWorkflowRun[]): string | null {
  const first = runs.at(0)
  return first ? first.runId : null
}
