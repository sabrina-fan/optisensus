import type {
  StudioClientError,
  StudioDisplay,
  StudioJobView,
  StudioPreviewLink,
  StudioProbe,
  StudioReadinessResponse,
  StudioReadinessView,
  StudioUpload,
} from '../../../../../../lib/frame-studio-api.ts'
import type { PendingUploadRecord, StudioSourceKind } from '../../../../../../lib/frame-studio-job.ts'
import { STUDIO_SOURCE_KINDS } from '../../../../../../lib/frame-studio-job.ts'

export type SourceSelection = {
  readonly assetId: string
  readonly versionId: string
  readonly fileName: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly kind: StudioSourceKind
}

export type UploadFlowState = {
  readonly upload: StudioUpload
  readonly record: PendingUploadRecord
  readonly status: 'uploading' | 'partial' | 'completing' | 'completed' | 'failed'
  readonly message: string
}

export type FrameObservation = {
  readonly mediaTime: number
  readonly presentedFrames?: number
}

export type FrameProofState =
  | { readonly ok: true; readonly actualPts: number; readonly mediaTime: number }
  | { readonly ok: false; readonly code: string; readonly message: string }
  | null

export type PreviewView = {
  readonly link: StudioPreviewLink
  readonly blobUrl: string | null
  readonly status: number | null
  readonly error: string
  readonly errorCode: string
  readonly revokedAt: string
}

export type PreviewWaiters = {
  readonly resolve: (observation: FrameObservation) => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled'])

const STATUS_LABELS: Readonly<Record<string, string>> = {
  ready: '待派发',
  pending: '待派发',
  dispatching: '待核对',
  accepted: '处理中 · 已受理',
  running: '处理中',
  awaiting_verification: '待核对',
  authorization_blocked: '授权失效',
  rate_limited: '限流等待',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
}

const CANCEL_PENDING_STATES = new Set(['requested', 'accepted'])
const RENEW_SOON_MS = 5_000

export function errorText(error: StudioClientError): string {
  return error.code === undefined ? error.message : `${error.message}（${error.code}）`
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status
}

export function isTerminalConflict(job: Pick<StudioJobView, 'error'>): boolean {
  return job.error?.code === 'TERMINAL_CONFLICT'
}

export function isCancelling(
  job: Pick<StudioJobView, 'status' | 'cancelRequested' | 'cancelState' | 'error'>,
): boolean {
  if (TERMINAL_STATUSES.has(job.status) || isTerminalConflict(job)) return false
  if (job.cancelState !== null && CANCEL_PENDING_STATES.has(job.cancelState)) return true
  return job.cancelRequested && job.cancelState !== 'completed' && job.cancelState !== 'superseded'
}

export function jobStatusLabel(
  job: Pick<StudioJobView, 'status' | 'cancelRequested' | 'cancelState' | 'error'>,
): string {
  if (isTerminalConflict(job)) return '终态冲突冻结'
  if (isCancelling(job)) return '取消中'
  return statusLabel(job.status)
}

export function cancelBadgeText(
  job: Pick<StudioJobView, 'status' | 'cancelRequested' | 'cancelState' | 'error'>,
): string {
  if (isTerminalConflict(job)) return '终态冲突 · 冻结'
  if (isCancelling(job)) {
    return job.cancelState === 'accepted' ? '取消中 · 平台已受理取消' : '取消中 · 等待平台确认'
  }
  if (job.cancelState === 'superseded') return '成功优先 · 取消已覆盖'
  if (job.cancelState === 'completed' && job.status === 'cancelled') return '取消已确认'
  return ''
}

function cancelStatusDescription(
  job: Pick<StudioJobView, 'status' | 'cancelRequested' | 'cancelState' | 'error'>,
): string | undefined {
  if (isTerminalConflict(job)) {
    return '终态冲突：平台终态与事件/本地记录矛盾，已冻结发布与结算，保留争议记录等待人工核对。'
  }
  if (isCancelling(job)) {
    return '取消中：已记录取消意图，等待平台权威终态；若平台成功先到，仍按已完成展示并仅结算一次。'
  }
  if (job.status === 'succeeded' && job.cancelState === 'superseded') {
    return '平台成功优先：已按完成展示并仅结算一次，取消不再生效，历史结果按原单鉴权查看。'
  }
  if (job.status === 'cancelled') {
    return '已取消：预留已释放、不产生扣费；原素材、历史登记对象与清理清单继续保留。'
  }
  return undefined
}

function failedStatusDescription(job: Pick<StudioJobView, 'status' | 'error'>): string | undefined {
  if (job.status !== 'failed') return undefined
  if (job.error?.code === 'GRANT_EXPIRED') {
    return '授权过期失败（不再自动重试）：不会自动重跑；核对权限后由发起人手动重试生成新单，原单证据保留。'
  }
  return '终态失败：不会自动重跑；核对失败依据后由发起人手动重试生成新单，原单证据与释放记录保留。'
}

function activeStatusDescription(status: string): string {
  if (status === 'authorization_blocked') {
    return '素材授权已过期、失效或被撤销：当前权限有效时自动续签原任务；续签失败会提示原因，不另发新单。'
  }
  if (status === 'accepted' || status === 'running') {
    return '处理中：平台已持久受理；可发起取消并等待平台权威终态，成功先到则优先完成并只结算一次。'
  }
  if (status === 'dispatching' || status === 'awaiting_verification') {
    return '无法确认平台是否已受理或终态；不会因超时另发新单，请等待查单或核对结果。'
  }
  return '待派发或可续签恢复；同一业务号只对应原任务。'
}

export function jobStatusDescription(
  job: Pick<StudioJobView, 'status' | 'cancelRequested' | 'cancelState' | 'error'>,
): string {
  return cancelStatusDescription(job) ?? failedStatusDescription(job) ?? activeStatusDescription(job.status)
}

export function needsAuthorizationRenewal(
  job: Pick<StudioJobView, 'status' | 'source'>,
  nowMs = Date.now(),
): boolean {
  if (TERMINAL_STATUSES.has(job.status)) return false
  if (job.status === 'authorization_blocked') return true
  const expiresAt = job.source.authorizationExpiresAt ? Date.parse(job.source.authorizationExpiresAt) : NaN
  return Number.isFinite(expiresAt) && expiresAt <= nowMs + RENEW_SOON_MS
}

export function pollShouldStop(job: Pick<StudioJobView, 'status' | 'error'>): boolean {
  return (
    TERMINAL_STATUSES.has(job.status) || job.status === 'authorization_blocked' || isTerminalConflict(job)
  )
}

export function canRenewJob(job: Pick<StudioJobView, 'status' | 'error'>): boolean {
  return !TERMINAL_STATUSES.has(job.status) && !isTerminalConflict(job)
}

export function mergeStudioHistory(
  previous: readonly StudioJobView[],
  latest: StudioJobView,
): StudioJobView[] {
  const found = previous.some((entry) => entry.jobId === latest.jobId)
  if (!found) return [latest, ...previous.filter((entry) => entry.jobId !== latest.jobId)]
  return previous.map((entry) => (entry.jobId === latest.jobId ? latest : entry))
}

export function reservationLabel(status: string): string {
  if (status === 'settled') return '已结算'
  if (status === 'reserved') return '已预留'
  if (status === 'released') return '已释放'
  return status
}

export function readable(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return '—'
}

export function uploadSummary(upload: StudioUpload): string {
  return `${upload.fileName} · ${upload.uploadedParts.length}/${upload.partCount} 片 · ${upload.byteSize} 字节`
}

export function isVideoType(type: string): boolean {
  return type === 'video/mp4' || type === 'video/webm' || type === 'video/quicktime'
}

export function inferredVideoType(fileName: string, declared: string): string {
  if (isVideoType(declared)) return declared
  if (fileName.toLowerCase().endsWith('.webm')) return 'video/webm'
  if (fileName.toLowerCase().endsWith('.mov')) return 'video/quicktime'
  return 'video/mp4'
}

export function waitVideoReady(video: HTMLVideoElement, timeoutMs = 8_000): Promise<void> {
  if (video.readyState >= 2) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('浏览器加载视频超时，无法确认画面'))
    }, timeoutMs)
    const onReady = (): void => {
      cleanup()
      resolve()
    }
    const onError = (): void => {
      cleanup()
      reject(new Error('浏览器无法解码该视频源，无法确认画面'))
    }
    const cleanup = (): void => {
      clearTimeout(timer)
      video.removeEventListener('loadeddata', onReady)
      video.removeEventListener('canplay', onReady)
      video.removeEventListener('error', onError)
    }
    video.addEventListener('loadeddata', onReady)
    video.addEventListener('canplay', onReady)
    video.addEventListener('error', onError)
  })
}

export function waitSeeked(video: HTMLVideoElement, timeoutMs = 5_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('浏览器定位超时，无法确认当前帧'))
    }, timeoutMs)
    const onSeeked = (): void => {
      cleanup()
      resolve()
    }
    const onError = (): void => {
      cleanup()
      reject(new Error('浏览器定位失败'))
    }
    const cleanup = (): void => {
      clearTimeout(timer)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
    }
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
  })
}

export async function createJpegBytes(
  video: HTMLVideoElement,
  width: number,
  height: number,
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器无法创建截图画布')
  context.drawImage(video, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/jpeg', 0.88)
  })
  if (!blob || blob.size === 0) throw new Error('浏览器未能生成 JPEG 截图')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { bytes, width, height }
}

export function kindLabel(kind: StudioSourceKind): string {
  return STUDIO_SOURCE_KINDS.find((entry) => entry.key === kind)?.label ?? kind
}

export function sourceKindText(kind: StudioSourceKind): string {
  return kindLabel(kind)
}

export function probeDisplayOf(readiness: StudioReadinessResponse | null): {
  view: StudioReadinessView | null
  probe: StudioProbe | null
  display: StudioDisplay | null
} {
  if (readiness === null) return { view: null, probe: null, display: null }
  const view = readiness.readiness
  return {
    view,
    probe: readiness.probe ?? view.probe ?? null,
    display: readiness.display ?? view.display ?? null,
  }
}

export function findJob(jobs: readonly StudioJobView[], jobId: string): StudioJobView | undefined {
  return jobs.find((entry) => entry.jobId === jobId)
}
