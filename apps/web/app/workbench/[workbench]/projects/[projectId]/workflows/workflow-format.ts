import type { WorkflowProgress, WorkflowStepStatus } from '../../../../../../lib/workflow-types.ts'

const RUN_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: '待推进',
  running: '待调度',
  waiting: '等待任务',
  waiting_confirmation: '等待确认',
  succeeded: '已完成',
  failed: '已失败',
}

const STEP_STATUS_LABELS: Readonly<Record<WorkflowStepStatus, string>> = {
  pending: '待执行',
  running: '等待任务',
  waiting_confirmation: '等待确认',
  succeeded: '已完成',
  failed: '已失败',
}

export function runStatusLabel(status: string): string {
  return RUN_STATUS_LABELS[status] ?? status
}

export function stepStatusLabel(status: string): string {
  return STEP_STATUS_LABELS[status as WorkflowStepStatus] ?? status
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function errorRecordText(record: Record<string, unknown>): string {
  const parts = [record.code, record.message].filter(
    (part): part is string => typeof part === 'string' && part.length > 0,
  )
  return parts.join(' · ')
}

export function errorText(value: unknown): string {
  if (typeof value === 'string') return value
  if (isPlainRecord(value)) {
    const text = errorRecordText(value)
    if (text.length > 0) return text
  }
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

function dimensionsText(record: Record<string, unknown>): string {
  if (typeof record.width !== 'number' || typeof record.height !== 'number') return ''
  return `${record.width}×${record.height}`
}

function outputParts(record: Record<string, unknown>): string[] {
  const parts: string[] = []
  if (typeof record.contentType === 'string') parts.push(record.contentType)
  const dimensions = dimensionsText(record)
  if (dimensions.length > 0) parts.push(dimensions)
  if (typeof record.byteSize === 'number') parts.push(`${record.byteSize} B`)
  return parts
}

export function outputSummary(value: unknown): string {
  if (!isPlainRecord(value)) {
    return typeof value === 'string' && value.length > 0 ? value : '已返回结果'
  }
  const parts = outputParts(value)
  return parts.length > 0 ? parts.join(' · ') : '已返回结果'
}

export function timeText(value: string | null | undefined): string {
  if (!value) return '—'
  return value.replace('T', ' ').slice(0, 19)
}

export function progressItems(progress: WorkflowProgress) {
  return [
    { key: 'succeeded', label: '已完成', value: progress.succeeded },
    { key: 'running', label: '等待中', value: progress.running },
    { key: 'waiting_confirmation', label: '等待确认', value: progress.waitingConfirmation },
    { key: 'pending', label: '待执行', value: progress.pending },
    { key: 'failed', label: '已失败', value: progress.failed },
  ] as const
}
