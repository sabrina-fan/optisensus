import { deriveImageWorkflowProgress, type ImageWorkflowProgress } from './domain.js'
import type {
  ImageWorkflowBindingRecord,
  ImageWorkflowItemRecord,
  ImageWorkflowRunRecord,
} from '../image-workflow-store.js'

export type ImageWorkflowBindingView = {
  readonly bindingId: string
  readonly templateId: string
  readonly templateVersion: number
  readonly templateName: string
  readonly templateSnapshotHash: string
  readonly canvasId: string
  readonly nodeId: string
  readonly canvasVersion: number
  readonly config: ImageWorkflowBindingRecord['config']
  readonly createdAt: string
}

type ImageWorkflowItemView = {
  readonly itemId: string
  readonly position: number
  readonly label: string
  readonly variables: Readonly<Record<string, string>>
  readonly prompt: string
  readonly parameters: Readonly<Record<string, unknown>>
  readonly status: ImageWorkflowItemRecord['status']
  readonly invocation: ImageWorkflowItemRecord['invocationMeta']
  readonly result: ImageWorkflowItemRecord['result']
  readonly error: ImageWorkflowItemRecord['error']
  readonly submittedAt: string | null
  readonly completedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type ImageWorkflowRunView = {
  readonly runId: string
  readonly bindingId: string
  readonly canvasId: string
  readonly nodeId: string
  readonly templateId: string
  readonly templateVersion: number
  readonly templateName: string
  readonly templateSnapshotHash: string
  readonly config: ImageWorkflowRunRecord['config']
  readonly canvasVersion: number
  readonly status: ImageWorkflowRunRecord['status']
  readonly progress: ImageWorkflowProgress
  readonly items: readonly ImageWorkflowItemView[]
  readonly createdAt: string
  readonly updatedAt: string
  readonly completedAt: string | null
}

export function bindingView(record: ImageWorkflowBindingRecord): ImageWorkflowBindingView {
  return {
    bindingId: record.id,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateName: record.templateName,
    templateSnapshotHash: record.templateSnapshotHash,
    canvasId: record.canvasId,
    nodeId: record.nodeId,
    canvasVersion: record.canvasVersion,
    config: record.config,
    createdAt: record.createdAt,
  }
}

function itemView(record: ImageWorkflowItemRecord): ImageWorkflowItemView {
  return {
    itemId: record.id,
    position: record.position,
    label: record.label,
    variables: record.variables,
    prompt: record.prompt,
    parameters: record.parameters,
    status: record.status,
    invocation: record.invocationMeta,
    result: record.result,
    error: record.error,
    submittedAt: record.submittedAt,
    completedAt: record.completedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export function runView(
  record: ImageWorkflowRunRecord,
  items: readonly ImageWorkflowItemRecord[],
): ImageWorkflowRunView {
  return {
    runId: record.id,
    bindingId: record.bindingId,
    canvasId: record.canvasId,
    nodeId: record.nodeId,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateName: record.templateName,
    templateSnapshotHash: record.templateSnapshotHash,
    config: record.config,
    canvasVersion: record.canvasBaseVersion,
    status: record.status,
    progress: deriveImageWorkflowProgress(items),
    items: items.map(itemView),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
  }
}
