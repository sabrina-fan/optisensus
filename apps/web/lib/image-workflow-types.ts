type ImageWorkflowItemStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled'

type ImageWorkflowRunStatus = 'pending' | 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled'

export type ImageWorkflowProgress = {
  total: number
  pending: number
  running: number
  succeeded: number
  failed: number
  cancelled: number
}

export type ImageWorkflowVariable = {
  key: string
  type?: string
  options?: string[]
  label?: string
  required: boolean
  defaultValue?: string
}

export type ImageWorkflowTemplateSnapshot = {
  schema: string
  variables: ImageWorkflowVariable[]
  promptTemplate: string
  negativePrompt?: string
  systemPrompt?: string
  seriesInstruction?: string
  category?: string
  description?: string
  targetCount?: number
}

export type ImageWorkflowConfig = {
  profileKey: string
  kind: 'image' | 'workflow'
  parameters: Record<string, unknown>
  references: unknown[]
  aspectRatio?: string
  count?: number
  workflow?: { key: string; version: string }
}

export type ImageWorkflowBinding = {
  bindingId: string
  templateId: string
  templateVersion: number
  templateName: string
  templateSnapshotHash: string
  canvasId: string
  nodeId: string
  canvasVersion: number
  config: ImageWorkflowConfig
  createdAt: string
}

type ImageWorkflowInvocation = {
  invocationId: string
  status: string
  provider?: string
  modelId?: string
  providerJobId?: string | null
}

type ImageWorkflowArchiveVersion = {
  versionId: string
  sha256: string
  byteSize?: number
  contentType?: string
  fileName?: string
  versionNumber?: number
  createdAt?: string
}

type ImageWorkflowRegistered = {
  assetId: string
  assetName?: string
  version: ImageWorkflowArchiveVersion
}

type ImageWorkflowResult = {
  generation?: { kind?: string; artifacts?: unknown[] }
  registered: ImageWorkflowRegistered[]
}

type ImageWorkflowItemError = {
  code: string
  message: string
}

export type ImageWorkflowItem = {
  itemId: string
  position: number
  label: string
  variables: Record<string, string>
  prompt: string
  parameters: Record<string, unknown>
  status: ImageWorkflowItemStatus
  invocation: ImageWorkflowInvocation | null
  result: ImageWorkflowResult | null
  error: ImageWorkflowItemError | null
  submittedAt: string | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

export type ImageWorkflowRun = {
  runId: string
  bindingId: string
  canvasId: string
  nodeId: string
  templateId: string
  templateVersion: number
  templateName: string
  templateSnapshotHash: string
  config: ImageWorkflowConfig
  canvasVersion: number
  status: ImageWorkflowRunStatus
  progress: ImageWorkflowProgress
  items: ImageWorkflowItem[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type WorkflowTemplateSummary = {
  templateId: string
  name: string
  kind: string
  workbench: string
  latestVersion: number
  status: string
}

export type WorkflowTemplateDetail = {
  templateId: string
  version: number
  name: string
  kind: string
  workbench: string
  snapshot: ImageWorkflowTemplateSnapshot
  snapshotHash: string
}

export type CanvasSummary = {
  id: string
  name: string
  version: number
  status: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type CanvasNodeLike = {
  id: string
  type: string
  title?: string
  metadata?: Record<string, unknown>
}

export type CanvasDetail = CanvasSummary & {
  document: { nodes?: CanvasNodeLike[] }
}

export type CanvasConfigNode = {
  nodeId: string
  title: string
  config: ImageWorkflowConfig | null
}

export type DraftRunItem = {
  seriesPrompt?: string
  label: string
  variables: Record<string, string>
}
