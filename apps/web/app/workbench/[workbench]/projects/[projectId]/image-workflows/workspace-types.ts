import type {
  CanvasDetail,
  CanvasSummary,
  DraftRunItem,
  ImageWorkflowBinding,
  ImageWorkflowRun,
  WorkflowTemplateDetail,
  WorkflowTemplateSummary,
} from '../../../../../../lib/image-workflow-types.ts'
import type { Batch, useWorkflowPreview } from './workflow-preview.ts'
export type Retry = {
  input: Batch
  reviewed: ReturnType<typeof useWorkflowPreview>['current']
  remaining: DraftRunItem[] | undefined
}

export type ImageWorkflowErrorView = { code: string; message: string }

export type ImageWorkflowUiState = {
  retry: Retry | null
  templates: WorkflowTemplateSummary[]
  canvases: CanvasSummary[]
  bindings: ImageWorkflowBinding[]
  runs: ImageWorkflowRun[]
  selectedTemplateId: string
  selectedCanvasId: string
  selectedNodeId: string
  selectedBindingId: string | null
  selectedRunId: string | null
  templateDetail: WorkflowTemplateDetail | null
  canvasDetail: CanvasDetail | null
  draftItems: DraftRunItem[]
  idempotencyKey: string
  loading: boolean
  busy: string | null
  error: ImageWorkflowErrorView | null
  notice: string | null
}

export type WorkspaceInput = {
  base: string
  templatesBase: string
  canvasesBase: string
  canWrite: boolean
}

type Patch = (next: Partial<ImageWorkflowUiState>) => void
export type RunTask = (key: string, task: () => Promise<void>) => Promise<void>
export type ActionDeps = WorkspaceInput & { state: ImageWorkflowUiState; patch: Patch; runTask: RunTask }
