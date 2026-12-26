import type {
  CanvasDetail,
  CanvasSummary,
  ImageWorkflowBinding,
  ImageWorkflowRun,
  WorkflowTemplateSummary,
  WorkflowTemplateDetail,
} from '../../../../../../lib/image-workflow-types.ts'
import { configNodesOf, defaultDraftItems } from './image-format.ts'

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

type BindReady = {
  template: WorkflowTemplateSummary
  canvas: CanvasDetail
  nodeId: string
}

export function bindReady(state: {
  templates: WorkflowTemplateSummary[]
  selectedTemplateId: string
  canvasDetail: CanvasDetail | null
  selectedNodeId: string
}): BindReady | null {
  const template = state.templates.find((item) => item.templateId === state.selectedTemplateId)
  const canvas = state.canvasDetail
  if (!template || !canvas || !state.selectedNodeId) return null
  return { template, canvas, nodeId: state.selectedNodeId }
}

export function boundPatch(
  state: { canvases: CanvasSummary[]; selectedNodeId: string },
  input: {
    binding: ImageWorkflowBinding
    bindings: ImageWorkflowBinding[]
    nextCanvas: CanvasDetail
    detail: WorkflowTemplateDetail
  },
) {
  const nodes = configNodesOf(input.nextCanvas)
  const keepNode = nodes.some((node) => node.nodeId === state.selectedNodeId)
  return {
    bindings: input.bindings,
    selectedBindingId: input.binding.bindingId,
    templateDetail: input.detail,
    draftItems: defaultDraftItems(input.detail),
    canvases: state.canvases.map((canvas) =>
      canvas.id === input.nextCanvas.id
        ? { ...canvas, version: input.nextCanvas.version, updatedAt: input.nextCanvas.updatedAt }
        : canvas,
    ),
    canvasDetail: input.nextCanvas,
    selectedCanvasId: input.nextCanvas.id,
    selectedNodeId: keepNode ? state.selectedNodeId : (nodes[0]?.nodeId ?? ''),
    notice: `已绑定模板 ${input.binding.templateName} v${input.binding.templateVersion} 到配置节点 ${input.binding.nodeId}`,
  }
}
