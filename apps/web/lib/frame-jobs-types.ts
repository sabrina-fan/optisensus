import type { UsageAmount } from './usage-amount.ts'
export const FRAME_MAX_ATTACHMENTS = 3

export type FrameMediaTime = {
  pts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
}

export type FrameMapping = {
  version: string
  timeBaseNumerator: number
  timeBaseDenominator: number
  frameIndex: number
  frameStartPts: number
  frameEndPts: number
  sourceFirstPts?: number
}

export type FramePlayerVersion = {
  versionId: string
  fileName: string
  kind: string
  marker: string
}

export type FrameJobOutput = {
  byteSize?: number
  sha256?: string
  contentType?: string
  actual?: FrameMediaTime
  sourceObjectVersion?: string
  objectVersion?: string
  width?: number
  height?: number
} | null

export type FrameJobErrorInfo = {
  code?: string
  retryable?: boolean
  lookupAttempts?: number
  maxLookupAttempts?: number
  lookupVia?: string
  nextLookupAt?: string
  attempt?: number
  maxAttempts?: number
} | null

export type FrameJobReservation = {
  reservationId: string
  model: string
  unit: string
  status: string
  estimatedAmount: UsageAmount
  measuredQuantity: UsageAmount
  settledAmount: UsageAmount
  reversedAmount: UsageAmount
  releaseReason: string | null
  executionId: string | null
  usageId: string | null
}

export type FrameJobOutboxView = {
  operation: string
  status: string
  attempts: number
  nextAttemptAt: string | null
  lastErrorCode: string | null
}

export type FrameJobView = {
  jobId: string
  intentKey: string
  taskKind: string
  operation: string
  status: string
  progress: number
  executionId: string | null
  executionStatus: string | null
  usageId: string | null
  output: FrameJobOutput
  error: FrameJobErrorInfo
  cancelRequested: boolean
  cancelState: string | null
  intentContext: {
    projectRevision: number
    playerVersion: FramePlayerVersion
    mapping: FrameMapping
    requestPoint: FrameMediaTime
    attachmentsBefore: number
    attachmentCount: number
  }
  source: {
    assetId: string | null
    versionId: string
    sha256: string
    byteSize: number
    objectVersion: string
    authorizationState: string
    authorizationExpiresAt: string
    width?: number
    height?: number
  }
  selection: Record<string, unknown>
  outputPolicy: Record<string, unknown>
  writePolicy: Record<string, unknown>
  retryPolicy: Record<string, unknown>
  attempts: number
  createdAt: string
  updatedAt: string
  terminalAt: string | null
  outbox: FrameJobOutboxView[]
  budget: { reservations: FrameJobReservation[] }
  reconciliation: {
    businessTask: string
    businessAttempts: number
    platformExecution: string
    platformAttempts: string
    attachments: { before: number; attached: number; total: number; limit: number }
    registration: string
    settlement: string
  }
}

export type FrameJobEvent = {
  seq: number
  type: string
  payload: Record<string, unknown>
  createdAt: string
}

export type FrameJobSummary = {
  jobId: string
  status: string
  progress: number
  executionId: string | null
  executionStatus: string | null
  usageId: string | null
  error: FrameJobErrorInfo
  terminalAt: string | null
  updatedAt: string
}

const STATUS_LABELS: Readonly<Record<string, string>> = {
  created: '已创建',
  pending: '待派发',
  ready: '待派发',
  dispatching: '待核对',
  accepted: '处理中 · 已受理',
  running: '处理中',
  awaiting_verification: '待核对',
  authorization_blocked: '授权失效',
  rate_limited: '限流等待',
  awaiting_approval: '等待审批',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
}

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled'])
const RESTING = new Set([
  'awaiting_verification',
  'authorization_blocked',
  'awaiting_approval',
  'rate_limited',
])

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status
}

export function isTerminalStatus(status: string): boolean {
  return TERMINAL.has(status)
}

function isRestingStatus(status: string): boolean {
  return RESTING.has(status)
}

export function streamShouldStop(status: string): boolean {
  return isTerminalStatus(status) || isRestingStatus(status)
}

export function statusDescription(status: string): string {
  if (status === 'awaiting_verification' || status === 'dispatching') {
    return '无法确认平台是否已受理，也不会因超时另发新单；请稍后查单或等待核对结果。'
  }
  if (status === 'authorization_blocked') {
    return '素材版本授权已失效；续签授权后可恢复同键派发，未核清前不会另发新单。'
  }
  if (status === 'accepted' || status === 'running') {
    return '处理中：平台已持久受理，关闭页面不会停止已受理任务。'
  }
  if (status === 'succeeded') return '已完成：仅一次有效执行、一次登记与最多一次结算。'
  if (status === 'cancelled') return '已取消：预留已释放，不产生扣费。'
  if (status === 'failed') return '执行或受理失败：按错误依据与账本记录核对。'
  if (status === 'rate_limited') return '平台限流，等待有限重试。'
  return '待派发或可重试，按同一业务号恢复进度。'
}

export function platformExecutionLabel(value: string): string {
  if (value === 'recorded') return '已记录'
  if (value === 'not_started') return '未开始'
  return '未知'
}

export function registrationLabel(value: string): string {
  if (value === 'recorded') return '已登记'
  if (value === 'not_executed') return '未执行'
  return '未知'
}

export function settlementLabel(value: string): string {
  if (value === 'settled') return '已结算'
  if (value === 'reserved') return '已预留待结算'
  if (value === 'released') return '已释放'
  if (value === 'not_required') return '无需预留'
  return '未知'
}

export function reservationStatusLabel(value: string): string {
  if (value === 'settled') return '已结算'
  if (value === 'reserved') return '已预留'
  if (value === 'released') return '已释放'
  return value
}

export function formatMs(value: number): string {
  if (!Number.isFinite(value)) return '未知'
  return Number.isInteger(value) ? `${value} ms` : `${value.toFixed(3)} ms`
}

export function timeMs(time: FrameMediaTime | undefined): number | undefined {
  if (!time || time.timeBaseDenominator === 0) return undefined
  return (time.pts * time.timeBaseNumerator * 1000) / time.timeBaseDenominator
}

export function shortHash(value: string | undefined): string {
  if (!value) return '未知'
  return value.length > 16 ? `${value.slice(0, 12)}…${value.slice(-4)}` : value
}

export function formatIso(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toISOString().replace('T', ' ').slice(0, 19)
}
