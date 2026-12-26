import type {
  CanvasConfigNode,
  CanvasDetail,
  CanvasNodeLike,
  DraftRunItem,
  ImageWorkflowConfig,
  ImageWorkflowProgress,
  ImageWorkflowTemplateSnapshot,
  WorkflowTemplateDetail,
} from '../../../../../../lib/image-workflow-types.ts'

const STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: '待运行',
  running: '运行中',
  succeeded: '已成功',
  failed: '已失败',
  cancelled: '已取消',
  partial: '部分成功',
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status
}

export function timeText(value: string | null | undefined): string {
  if (!value) return '—'
  return value.replace('T', ' ').slice(0, 19)
}

export function configText(config: ImageWorkflowConfig | null | undefined): string {
  if (!config) return '未配置 imageWorkflowConfig'
  const parts = [`模型配置 ${config.profileKey}`, `类型 ${config.kind}`]
  if (config.aspectRatio) parts.push(`宽高比 ${config.aspectRatio}`)
  if (config.count !== undefined) parts.push(`数量 ${config.count}`)
  if (config.workflow) parts.push(`工作流 ${config.workflow.key}@${config.workflow.version}`)
  return parts.join(' · ')
}

function configOfNode(node: CanvasNodeLike): ImageWorkflowConfig | null {
  const raw = node.metadata?.imageWorkflowConfig
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (typeof record.profileKey !== 'string' || record.profileKey.length === 0) return null
  return record as unknown as ImageWorkflowConfig
}

export function configNodesOf(canvas: CanvasDetail | null): CanvasConfigNode[] {
  if (!canvas) return []
  const nodes = Array.isArray(canvas.document?.nodes) ? canvas.document.nodes : []
  return nodes
    .filter((node) => node.type === 'config')
    .map((node) => ({
      nodeId: node.id,
      title: typeof node.title === 'string' && node.title.length > 0 ? node.title : node.id,
      config: configOfNode(node),
    }))
}

export function variablesOf(
  template: WorkflowTemplateDetail | null,
): ImageWorkflowTemplateSnapshot['variables'] {
  const variables = template?.snapshot?.variables
  return Array.isArray(variables) ? variables : []
}

export function newDraftItem(template: WorkflowTemplateDetail | null): DraftRunItem {
  const variables: Record<string, string> = {}
  for (const variable of variablesOf(template)) {
    variables[variable.key] = variable.defaultValue || (variable.type === 'boolean' ? 'false' : '')
  }
  return { label: '', variables }
}

export function defaultDraftItems(template: WorkflowTemplateDetail | null): DraftRunItem[] {
  return [newDraftItem(template), newDraftItem(template)]
}

export function newIdempotencyKey(): string {
  const random = globalThis.crypto?.randomUUID?.()
  if (random) return `ui-${random}`
  return `ui-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`
}

export function progressItems(progress: ImageWorkflowProgress) {
  return [
    { key: 'total', label: '总数', value: progress.total },
    { key: 'pending', label: '待运行', value: progress.pending },
    { key: 'running', label: '运行中', value: progress.running },
    { key: 'succeeded', label: '成功', value: progress.succeeded },
    { key: 'failed', label: '失败', value: progress.failed },
    { key: 'cancelled', label: '已取消', value: progress.cancelled },
  ] as const
}
