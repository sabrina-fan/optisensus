import type { ChangeEvent, SyntheticEvent } from 'react'
import type { ObservationRuntime } from './observation-runtime.ts'
import {
  EMPTY_MEDIA,
  mediaStateForVideo,
  sampleTargetFor,
  setVideoCurrentTime,
  type PlayerSessionRuntimeState,
} from './player-session-model.ts'
import type { FramePlayerConfig } from './samples.ts'

export interface MediaControlRuntimeOptions {
  config: FramePlayerConfig
  state: PlayerSessionRuntimeState
  observation: ObservationRuntime
}

export class MediaControlRuntime {
  private config: FramePlayerConfig
  private readonly state: PlayerSessionRuntimeState
  private readonly observation: ObservationRuntime
  private preparedVideo: HTMLVideoElement | null = null
  private attachedVideo: HTMLVideoElement | null = null
  private ignoreNextPause = false

  constructor(options: MediaControlRuntimeOptions) {
    this.config = options.config
    this.state = options.state
    this.observation = options.observation
  }

  update(config: FramePlayerConfig): void {
    this.config = config
  }

  mount = (): void => {
    this.observation.mount()
    const video = this.state.videoRef.current
    if (video === null) return
    this.attachedVideo = video
    this.observation.trackVideo(video)
    video.addEventListener('error', this.handleMediaError)
    if (video.error) this.handleMediaError()
    else if (video.readyState >= 1) this.prepareLoadedVideo(video)
  }

  unmount = (): void => {
    this.attachedVideo?.removeEventListener('error', this.handleMediaError)
    this.attachedVideo = null
    this.preparedVideo = null
    this.observation.stop()
  }

  handleLoadedMetadata = (event: SyntheticEvent<HTMLVideoElement>): void => {
    this.prepareLoadedVideo(event.currentTarget)
  }

  handlePlay = (event: SyntheticEvent<HTMLVideoElement>): void => {
    void event
    this.observation.disarmTestDouble()
    this.observation.beginLocating()
    this.state.setPlaying(true)
  }

  handlePause = (event: SyntheticEvent<HTMLVideoElement>): void => {
    if (this.ignoreNextPause) {
      this.ignoreNextPause = false
      return
    }
    this.state.setPlaying(false)
    this.observation.disarmTestDouble()
    if (event.currentTarget.ended) return
    if (this.config.observationMode === 'frame-pixels') {
      this.observation.observePausedFrame(event.currentTarget)
      return
    }
    this.observation.runWithoutFramePixels()
  }

  handleEnded = (event: SyntheticEvent<HTMLVideoElement>): void => {
    void event
    this.state.setPlaying(false)
    this.observation.disarmTestDouble()
    if (this.config.observationMode === 'frame-pixels') {
      this.observation.failAndClear(
        '视频已播放结束，定位超出可判定区间',
        '无法判定展示帧：视频已播放结束，请重新定位后重试，未派发',
      )
      return
    }
    this.observation.runWithoutFramePixels()
  }

  handleError = (event: SyntheticEvent<HTMLVideoElement>): void => {
    void event
    this.handleMediaError()
  }

  togglePlayback = async (): Promise<void> => {
    const video = this.state.videoRef.current
    if (video === null) return
    if (!video.paused) {
      video.pause()
      return
    }
    try {
      await video.play()
    } catch {
      this.state.setPlaying(false)
      this.observation.failPosition(
        '视频播放失败',
        '无法证实当前显示帧：视频播放失败，请重新定位后重试，未派发',
      )
    }
  }

  handleSliderChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const targetText = event.target.value
    const target = Number(targetText)
    if (!Number.isFinite(target)) return
    this.observation.disarmTestDouble()
    this.state.requestRef.current = targetText
    this.state.setRequestSeconds(targetText)
    const video = this.state.videoRef.current
    if (video === null) {
      this.observation.failPosition('播放器未就绪', '无法证实当前显示帧：播放器未就绪，未派发')
      return
    }
    if (this.config.observationMode !== 'frame-pixels') {
      setVideoCurrentTime(video, target)
      this.observation.runWithoutFramePixels()
      return
    }
    if (!video.paused) {
      this.ignoreNextPause = true
      video.pause()
      this.state.setPlaying(false)
    }
    this.observation.observeSeek(video, target)
  }

  private handleMediaError = (): void => {
    this.observation.clearAll()
    this.state.setMedia(EMPTY_MEDIA)
  }

  private prepareLoadedVideo(video: HTMLVideoElement): void {
    if (this.preparedVideo === video) return
    this.preparedVideo = video
    const checked = mediaStateForVideo(video)
    this.state.setMedia(checked.media)
    if (!checked.valid) {
      this.observation.clearAll()
      return
    }
    this.observation.clearForFreshVideo()
    this.state.requestRef.current = this.config.sampleRequestSeconds
    this.state.setRequestSeconds(this.config.sampleRequestSeconds)
    const target = sampleTargetFor(this.config.sampleRequestSeconds)
    if (!target.ok) {
      this.observation.failAndClear(target.reason, target.prompt)
      return
    }
    this.observation.prepareObservation(video, target.target)
  }
}
