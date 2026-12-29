import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import type {
  CanvasArchiveReport,
  CanvasBackgroundMode,
  CanvasNode,
  CanvasProject,
  CanvasProjectSummary,
} from '../../../lib/canvas-archive-types.ts'

export type CanvasProjectOption = {
  id: string
  name: string
  canWrite: boolean
}

export type CanvasWorkspaceOption = {
  detail?: WorkbenchDetail
  id: string
  name: string
  role: string
  canWrite: boolean
  projects?: readonly CanvasProjectOption[]
}

export type ImportStatus = {
  state: 'idle' | 'loading' | 'success' | 'error'
  message: string
  report?: CanvasArchiveReport
  fileName?: string
}

export type ExportStatus = {
  state: 'idle' | 'loading' | 'success' | 'error'
  message: string
}

export type ActionState = {
  state: 'idle' | 'success' | 'error'
  message: string
}

export type BusyState =
  | 'manage'
  | 'import'
  | 'export'
  | 'save'
  | 'rename'
  | 'refresh'
  | 'frame'
  | 'derive'
  | null

export type CanvasGroupEntry = {
  node: CanvasNode
  members: string[]
}

export const IDLE_EXPORT_STATUS: ExportStatus = { state: 'idle', message: '' }

export const IDLE_ACTION: ActionState = { state: 'idle', message: '' }

export const BACKGROUND_OPTIONS: readonly CanvasBackgroundMode[] = ['dots', 'lines', 'blank']

export const BACKGROUND_LABELS: Readonly<Record<CanvasBackgroundMode, string>> = {
  dots: '点阵',
  lines: '线条',
  blank: '空白',
}

export function summaryOf(project: CanvasProject): CanvasProjectSummary {
  return {
    id: project.id,
    name: project.name,
    version: project.version,
    status: project.status,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    deletedAt: project.deletedAt,
  }
}

function groupIdOf(node: CanvasNode): string | undefined {
  const value = node.metadata.groupId
  return typeof value === 'string' ? value : undefined
}

export function groupsOf(nodes: CanvasNode[]): CanvasGroupEntry[] {
  const groups = nodes.filter((node) => node.type === 'group')
  return groups.map((node) => ({
    node,
    members: nodes.filter((candidate) => groupIdOf(candidate) === node.id).map((candidate) => candidate.id),
  }))
}

export function formatOf(report: CanvasArchiveReport | undefined): string {
  const format = report?.format
  if (!format) return '—'
  const version = format.version === null || format.version === undefined ? '?' : String(format.version)
  return `${format.kind ?? 'unknown'} v${version}`
}
