import { decodeFramePixels, type PixelDecodeFailureCode, type PixelDecodeResult } from './frame-pixels.ts'
import type { ObservedDisplay } from './positioning.ts'

type ObservationFailureCode =
  | 'not-ready'
  | 'decode-failed'
  | 'ambiguous'
  | 'unsupported-size'
  | 'invalid-version'

export type FrameObservationResult =
  | {
      ok: true
      observation: ObservedDisplay
      versionCode: number
      frameIndex: number
      observationSource: 'frame-pixels'
    }
  | {
      ok: false
      code: ObservationFailureCode
      reason: string
      userPrompt: string
    }

export interface PresentedFrame {
  sequence: number
  mediaTimeSeconds: number
  presentedFrames: number
}

export interface VideoFrameTracker {
  currentSequence: () => number
  latest: () => PresentedFrame | null
  waitForNext: (afterSequence: number, signal: AbortSignal, timeoutMs?: number) => Promise<PresentedFrame>
  stop: () => void
}

type FrameObservationFailure = Extract<FrameObservationResult, { ok: false }>

interface FrameWaiter {
  afterSequence: number
  resolve: (frame: PresentedFrame) => void
  reject: (error: Error) => void
  cleanup: () => void
}

const DEFAULT_PRESENTATION_TIMEOUT_MS = 10000

function abortError(): Error {
  return new DOMException('操作已取消', 'AbortError')
}

function failure(code: ObservationFailureCode, reason: string, userPrompt: string): FrameObservationFailure {
  return { ok: false, code, reason, userPrompt }
}

function hasFrameCallbackSupport(video: HTMLVideoElement): boolean {
  return (
    typeof video.requestVideoFrameCallback === 'function' &&
    typeof video.cancelVideoFrameCallback === 'function'
  )
}

class FrameWaitRegistry {
  private readonly waiters = new Set<FrameWaiter>()

  resolve(sequence: number, frame: PresentedFrame): void {
    for (const waiter of this.waiters) {
      if (waiter.afterSequence >= sequence) continue
      waiter.cleanup()
      waiter.resolve(frame)
    }
  }

  add(afterSequence: number, signal: AbortSignal, timeoutMs: number): Promise<PresentedFrame> {
    return new Promise<PresentedFrame>((resolve, reject) => {
      const onAbort = () => {
        waiter.cleanup()
        reject(abortError())
      }
      const timer = setTimeout(() => {
        waiter.cleanup()
        reject(new Error('等待浏览器呈现实际视频帧超时'))
      }, timeoutMs)
      const waiter: FrameWaiter = {
        afterSequence,
        resolve,
        reject,
        cleanup: () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', onAbort)
          this.waiters.delete(waiter)
        },
      }
      signal.addEventListener('abort', onAbort, { once: true })
      this.waiters.add(waiter)
    })
  }

  stop(): void {
    for (const waiter of this.waiters) {
      waiter.cleanup()
      waiter.reject(new Error('视频帧呈现监听已停止'))
    }
  }
}

class FrameTrackingSession implements VideoFrameTracker {
  private sequence = 0
  private current: PresentedFrame | null = null
  private stopped = false
  private handle: number | null = null
  private readonly waiters = new FrameWaitRegistry()
  private readonly video: HTMLVideoElement
  private readonly supported: boolean

  constructor(video: HTMLVideoElement, supported: boolean) {
    this.video = video
    this.supported = supported
  }

  start(): VideoFrameTracker {
    if (this.supported) this.schedule()
    return this
  }

  currentSequence = (): number => this.sequence

  latest = (): PresentedFrame | null => this.current

  waitForNext = (
    afterSequence: number,
    signal: AbortSignal,
    timeoutMs = DEFAULT_PRESENTATION_TIMEOUT_MS,
  ): Promise<PresentedFrame> => {
    if (!this.supported) return Promise.reject(new Error('浏览器不支持视频帧呈现回调'))
    if (this.stopped) return Promise.reject(new Error('视频帧呈现监听已停止'))
    if (signal.aborted) return Promise.reject(abortError())
    if (this.current !== null && this.current.sequence > afterSequence) {
      return Promise.resolve(this.current)
    }
    return this.waiters.add(afterSequence, signal, timeoutMs)
  }

  stop = (): void => {
    if (this.stopped) return
    this.stopped = true
    if (this.handle !== null && this.supported) this.video.cancelVideoFrameCallback(this.handle)
    this.handle = null
    this.waiters.stop()
  }

  private schedule(): void {
    if (this.stopped || !this.supported || this.handle !== null) return
    this.handle = this.video.requestVideoFrameCallback((_now, metadata) => this.receive(metadata))
  }

  private receive(metadata: VideoFrameCallbackMetadata): void {
    this.handle = null
    if (this.stopped) return
    this.sequence += 1
    const frame: PresentedFrame = {
      sequence: this.sequence,
      mediaTimeSeconds: metadata.mediaTime,
      presentedFrames: metadata.presentedFrames,
    }
    this.current = frame
    this.waiters.resolve(this.sequence, frame)
    this.schedule()
  }
}

export function trackVideoFrames(video: HTMLVideoElement): VideoFrameTracker {
  return new FrameTrackingSession(video, hasFrameCallbackSupport(video)).start()
}

export function waitForVideoSeek(
  video: HTMLVideoElement,
  signal: AbortSignal,
  timeoutMs = DEFAULT_PRESENTATION_TIMEOUT_MS,
): Promise<void> {
  if (video.readyState < 1) {
    return Promise.reject(new Error('视频元数据尚未加载'))
  }
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<void>((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
    }
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve()
    }
    const onAbort = () => finish(abortError())
    const onSeeked = () => finish()
    const onError = () => finish(new Error('视频加载失败'))
    const timer = setTimeout(() => finish(new Error('等待视频定位完成超时')), timeoutMs)
    signal.addEventListener('abort', onAbort, { once: true })
    video.addEventListener('seeked', onSeeked, { once: true })
    video.addEventListener('error', onError, { once: true })
  })
}

function hasReadyDimensions(video: HTMLVideoElement): boolean {
  return (
    video.readyState >= 2 &&
    Number.isFinite(video.videoWidth) &&
    Number.isFinite(video.videoHeight) &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  )
}

async function acquireBitmap(
  video: HTMLVideoElement,
): Promise<{ ok: true; bitmap: ImageBitmap } | FrameObservationFailure> {
  try {
    return { ok: true, bitmap: await createImageBitmap(video) }
  } catch (error) {
    return failure(
      'decode-failed',
      error instanceof Error ? error.message : '无法读取视频当前帧',
      '无法证实当前显示帧：读取画面失败，请定位或暂停后重试，未派发',
    )
  }
}

function pixelFailureUserPrompt(code: PixelDecodeFailureCode): string {
  if (code === 'invalid-version') return '无法证实当前显示帧：画面版本标记无效，请重新选择版本，未派发'
  if (code === 'ambiguous') {
    return '无法证实当前显示帧：画面版本或帧标记不清晰，请暂停或定位后重试，未派发'
  }
  return '无法证实当前显示帧：画面尺寸或像素无法识别，请定位或暂停后重试，未派发'
}

function observationFailureCode(code: PixelDecodeFailureCode): ObservationFailureCode {
  if (code === 'ambiguous') return 'ambiguous'
  if (code === 'invalid-version') return 'invalid-version'
  return 'unsupported-size'
}

function pixelDecodeFailure(decoded: Extract<PixelDecodeResult, { ok: false }>): FrameObservationFailure {
  return failure(observationFailureCode(decoded.code), decoded.reason, pixelFailureUserPrompt(decoded.code))
}

function readBitmapPixels(bitmap: ImageBitmap): { ok: true; pixels: ImageData } | FrameObservationFailure {
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) {
    return failure(
      'decode-failed',
      '无法创建画布上下文',
      '无法证实当前显示帧：读取画面失败，请定位或暂停后重试，未派发',
    )
  }
  context.drawImage(bitmap, 0, 0)
  return { ok: true, pixels: context.getImageData(0, 0, bitmap.width, bitmap.height) }
}

function observeBitmap(bitmap: ImageBitmap): FrameObservationResult {
  const pixels = readBitmapPixels(bitmap)
  if (!pixels.ok) return pixels
  const decoded = decodeFramePixels(bitmap.width, bitmap.height, pixels.pixels.data)
  if (!decoded.ok) return pixelDecodeFailure(decoded)
  return {
    ok: true,
    observation: {
      versionMarker: decoded.versionMarker,
      frameLabel: decoded.frameLabel,
      source: 'frame-pixels',
    },
    versionCode: decoded.versionCode,
    frameIndex: decoded.frameIndex,
    observationSource: 'frame-pixels',
  }
}

export async function observeDisplayedFrame(video: HTMLVideoElement): Promise<FrameObservationResult> {
  if (!hasReadyDimensions(video)) {
    return failure(
      'not-ready',
      '视频当前帧尚未就绪',
      '无法证实当前显示帧：画面尚未就绪，请定位或暂停后重试，未派发',
    )
  }
  const acquired = await acquireBitmap(video)
  if (!acquired.ok) return acquired
  try {
    return observeBitmap(acquired.bitmap)
  } catch (error) {
    return failure(
      'decode-failed',
      error instanceof Error ? error.message : '画布像素读取失败',
      '无法证实当前显示帧：读取画面失败，请定位或暂停后重试，未派发',
    )
  } finally {
    acquired.bitmap.close()
  }
}
