import {
  observeDisplayedFrame,
  trackVideoFrames,
  waitForVideoSeek,
  type FrameObservationResult,
  type PresentedFrame,
  type VideoFrameTracker,
} from './browser-observation.ts'
import { displayFailure, setVideoCurrentTime, type ObservationStatePort } from './player-session-model.ts'
import {
  lookupFrameAtSeconds,
  resolveFramePosition,
  type MediaVersion,
  type ObservedDisplay,
} from './positioning.ts'
import type { FramePlayerConfig } from './samples.ts'

interface OperationToken {
  generation: number
  signal: AbortSignal
  abort: () => void
}

export interface ObservationRuntimeOptions {
  version: MediaVersion
  config: FramePlayerConfig
  state: ObservationStatePort
}

export class ObservationRuntime {
  private version: MediaVersion
  private config: FramePlayerConfig
  private readonly state: ObservationStatePort
  private generation = 0
  private mounted = true
  private tracker: VideoFrameTracker | null = null
  private controller: AbortController | null = null
  private testDoubleAllowed: boolean

  constructor(options: ObservationRuntimeOptions) {
    this.version = options.version
    this.config = options.config
    this.state = options.state
    this.testDoubleAllowed =
      options.config.observationMode === 'test-double' &&
      options.config.testDoubleVersionId === options.version.id
  }

  update(version: MediaVersion, config: FramePlayerConfig): void {
    this.version = version
    this.config = config
  }

  mount(): void {
    this.mounted = true
  }

  stop(): void {
    this.mounted = false
    this.controller?.abort()
    this.controller = null
    this.generation += 1
    this.tracker?.stop()
    this.tracker = null
  }

  disarmTestDouble(): void {
    this.testDoubleAllowed = false
  }

  trackVideo(video: HTMLVideoElement): VideoFrameTracker {
    if (this.tracker === null) this.tracker = trackVideoFrames(video)
    return this.tracker
  }

  beginLocating(): void {
    this.beginOperation()
    this.state.setLocating(true)
    this.state.setPosition(null)
    this.state.setObserved(null)
    this.state.setReadbackSeconds(null)
  }

  clearAll(): void {
    this.beginOperation()
    this.state.setLocating(false)
    this.state.setPosition(null)
    this.state.setObserved(null)
    this.state.setReadbackSeconds(null)
  }

  clearForFreshVideo(): void {
    this.state.setPosition(null)
    this.state.setObserved(null)
    this.state.setReadbackSeconds(null)
  }

  failPosition(reason: string, prompt: string): void {
    this.beginOperation()
    this.state.setLocating(false)
    this.state.setPosition(displayFailure(reason, prompt))
  }

  failAndClear(reason: string, prompt: string): void {
    this.beginOperation()
    this.state.setLocating(false)
    this.state.setReadbackSeconds(null)
    this.state.setObserved(null)
    this.state.setPosition(displayFailure(reason, prompt))
  }

  prepareObservation(video: HTMLVideoElement, target: number | null): void {
    if (this.config.observationMode === 'test-double') {
      setVideoCurrentTime(video, target)
      this.runTestDouble()
      return
    }
    if (this.config.observationMode === 'none') {
      setVideoCurrentTime(video, target)
      this.runNoObservation()
      return
    }
    this.observeSeek(video, target ?? video.currentTime)
  }

  runWithoutFramePixels(): void {
    this.state.setLocating(false)
    if (this.config.observationMode === 'test-double') this.runTestDouble()
    else this.runNoObservation()
  }

  observeSeek(video: HTMLVideoElement, targetSeconds: number): void {
    const token = this.beginOperation()
    this.beginPendingObservation()
    void (async () => {
      try {
        const tracker = this.trackVideo(video)
        const { mapping } = this.version
        const seeked = waitForVideoSeek(video, token.signal)
        // 首帧回调可能在 seek 发起后才送达，目标帧也可能早于 seeked。
        const presented = tracker.waitForNext((frame) => {
          const readback = lookupFrameAtSeconds(mapping, video.currentTime)
          const display = lookupFrameAtSeconds(mapping, frame.mediaTimeSeconds)
          // 无效时间交给最终校验拒绝，仅跳过已知属于其他帧的回调。
          return !readback.ok || !display.ok || readback.frameIndex === display.frameIndex
        }, token.signal)
        let presentedFrame: PresentedFrame | null = null
        try {
          video.currentTime = targetSeconds
          const [, frame] = await Promise.all([seeked, presented])
          presentedFrame = frame
        } catch (error) {
          this.observeFailure(token, video, error, '画面定位等待失败')
          token.abort()
          await Promise.allSettled([seeked, presented])
          return
        }
        if (!this.isCurrent(token, video)) return
        const pixelResult = await observeDisplayedFrame(video)
        if (!this.isCurrent(token, video)) return
        this.finishObservation(token, video, video.currentTime, presentedFrame, pixelResult)
      } catch (error: unknown) {
        this.observeFailure(token, video, error, '画面定位等待失败')
      }
    })()
  }

  observePausedFrame(video: HTMLVideoElement): void {
    const token = this.beginOperation()
    this.beginPendingObservation()
    void (async () => {
      try {
        const tracker = this.trackVideo(video)
        const pixelResult = await observeDisplayedFrame(video)
        if (!this.isCurrent(token, video)) return
        this.finishObservation(token, video, video.currentTime, tracker.latest(), pixelResult)
      } catch (error: unknown) {
        this.observeFailure(token, video, error, '暂停帧观测失败')
      }
    })()
  }

  private beginOperation(): OperationToken {
    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    this.generation += 1
    return {
      generation: this.generation,
      signal: controller.signal,
      abort: () => controller.abort(),
    }
  }

  private beginPendingObservation(): void {
    this.state.setLocating(true)
    this.state.setPosition(null)
    this.state.setObserved(null)
    this.state.setReadbackSeconds(null)
  }

  private isCurrent(token: OperationToken, video: HTMLVideoElement): boolean {
    return (
      this.mounted &&
      !token.signal.aborted &&
      this.generation === token.generation &&
      this.state.videoRef.current === video
    )
  }

  private failObservation(
    token: OperationToken,
    video: HTMLVideoElement,
    reason: string,
    userPrompt: string,
  ): void {
    if (!this.isCurrent(token, video)) return
    this.state.setLocating(false)
    this.state.setObserved(null)
    this.state.setReadbackSeconds(null)
    this.state.setPosition(displayFailure(reason, userPrompt))
  }

  private observeFailure(
    token: OperationToken,
    video: HTMLVideoElement,
    error: unknown,
    fallbackReason: string,
  ): void {
    const reason = error instanceof Error ? error.message : fallbackReason
    this.failObservation(token, video, reason, `无法证实当前显示帧：${reason}，请定位或暂停后重试，未派发`)
  }

  private finishObservation(
    token: OperationToken,
    video: HTMLVideoElement,
    readback: number,
    presentedFrame: PresentedFrame | null,
    pixelResult: FrameObservationResult,
  ): void {
    if (!this.isCurrent(token, video)) return
    if (!Number.isFinite(readback) || readback < 0) {
      this.failObservation(token, video, '回读时间无效', '无法证实当前显示帧：回读时间无效，未派发')
      return
    }
    if (!pixelResult.ok) {
      this.failObservation(token, video, pixelResult.reason, pixelResult.userPrompt)
      return
    }
    if (presentedFrame === null || !Number.isFinite(presentedFrame.mediaTimeSeconds)) {
      this.failObservation(
        token,
        video,
        '浏览器呈现帧时间无效',
        '无法证实当前显示帧：呈现帧时间无效，请定位或暂停后重试，未派发',
      )
      return
    }
    const observedDisplay: ObservedDisplay = {
      ...pixelResult.observation,
      presentedMediaTimeSeconds: String(presentedFrame.mediaTimeSeconds),
    }
    const readbackText = String(readback)
    const resolved = resolveFramePosition({
      version: this.version,
      requestedSeconds: this.state.requestRef.current,
      readbackSeconds: readbackText,
      observed: observedDisplay,
      contract: this.config.contract,
    })
    if (!this.isCurrent(token, video)) return
    this.state.setLocating(false)
    this.state.setReadbackSeconds(readbackText)
    this.state.setObserved(observedDisplay)
    this.state.setPosition(resolved)
  }

  private runTestDouble(): void {
    this.beginOperation()
    this.beginPendingInline()
    if (!this.testDoubleAllowed) {
      this.state.setPosition(
        displayFailure(
          '固定注入测试替身不能沿用于切换后的版本或重新定位',
          '无法证实当前显示帧：固定注入测试替身不可沿用，请重新选择版本或使用真实像素观测，未派发',
        ),
      )
      return
    }
    if (this.config.injectedObservedDisplay === null) {
      this.state.setPosition(
        displayFailure('测试替身未提供所见显示标记', '无法证实当前显示帧，请定位或暂停后重试，未派发'),
      )
      return
    }
    this.resolveInjectedPosition(this.config.injectedObservedDisplay)
  }

  private resolveInjectedPosition(observed: ObservedDisplay): void {
    const readbackSeconds = this.config.injectedReadbackSeconds
    const resolved = resolveFramePosition({
      version: this.version,
      requestedSeconds: this.state.requestRef.current,
      readbackSeconds,
      observed,
      contract: this.config.contract,
    })
    if (readbackSeconds === null) {
      this.state.setPosition(resolved)
      return
    }
    this.state.setReadbackSeconds(readbackSeconds)
    this.state.setObserved(observed)
    this.state.setPosition(resolved)
  }

  private runNoObservation(): void {
    this.beginOperation()
    this.beginPendingInline()
    this.state.setPosition(
      resolveFramePosition({
        version: this.version,
        requestedSeconds: this.state.requestRef.current,
        readbackSeconds: null,
        observed: null,
        contract: this.config.contract,
      }),
    )
  }

  private beginPendingInline(): void {
    this.state.setLocating(false)
    this.state.setReadbackSeconds(null)
    this.state.setObserved(null)
  }
}
