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

export function errorText(error: StudioClientError): string {
  return error.code === undefined ? error.message : `${error.message}（${error.code}）`
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status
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
