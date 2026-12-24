import type { ChangeEvent, Dispatch, RefObject, SetStateAction, SyntheticEvent } from 'react'
import { buildAttachEvidence, evaluateAttachGate } from './attach-evidence.ts'
import {
  mappingDurationSeconds,
  rationalToNumber,
  secondsToPlayerSeconds,
  type AttachEvidence,
  type AttachGateResult,
  type MediaVersion,
  type ObservedDisplay,
  type PositionResult,
  type RationalInput,
  type SelectionResult,
} from './positioning.ts'
import type { FramePlayerConfig } from './samples.ts'

export interface MediaState {
  loaded: boolean
  width: number | null
  height: number | null
}

export interface PlayerSession {
  videoRef: RefObject<HTMLVideoElement | null>
  media: MediaState
  locating: boolean
  playing: boolean
  requestSeconds: RationalInput | null
  readbackSeconds: RationalInput | null
  observed: ObservedDisplay | null
  position: PositionResult | null
  gate: AttachGateResult
  playerTimeText: string
  markerText: string
  sliderValue: number
  sliderMax: number
  togglePlayback: () => Promise<void>
  handleSliderChange: (event: ChangeEvent<HTMLInputElement>) => void
  handleAttach: () => void
  handleLoadedMetadata: (event: SyntheticEvent<HTMLVideoElement>) => void
  handlePlay: (event: SyntheticEvent<HTMLVideoElement>) => void
  handlePause: (event: SyntheticEvent<HTMLVideoElement>) => void
  handleEnded: (event: SyntheticEvent<HTMLVideoElement>) => void
  handleError: (event: SyntheticEvent<HTMLVideoElement>) => void
}

export interface ObservationStatePort {
  videoRef: RefObject<HTMLVideoElement | null>
  requestRef: RefObject<RationalInput | null>
  setLocating: Dispatch<SetStateAction<boolean>>
  setReadbackSeconds: Dispatch<SetStateAction<RationalInput | null>>
  setObserved: Dispatch<SetStateAction<ObservedDisplay | null>>
  setPosition: Dispatch<SetStateAction<PositionResult | null>>
}

export interface PlayerSessionRuntimeState extends ObservationStatePort {
  media: MediaState
  setMedia: Dispatch<SetStateAction<MediaState>>
  locating: boolean
  readbackSeconds: RationalInput | null
  observed: ObservedDisplay | null
  position: PositionResult | null
  playing: boolean
  setPlaying: Dispatch<SetStateAction<boolean>>
  requestSeconds: RationalInput | null
  setRequestSeconds: Dispatch<SetStateAction<RationalInput | null>>
}

export const EMPTY_MEDIA: MediaState = { loaded: false, width: null, height: null }

export function displayFailure(reason: string, userPrompt: string): PositionResult {
  return { ok: false, code: 'display-unconfirmed', reason, userPrompt }
}

function safePlayerSeconds(value: RationalInput | null): string | null {
  if (value === null) return null
  try {
    return secondsToPlayerSeconds(value)
  } catch {
    return null
  }
}

function numericOrZero(value: RationalInput | null): number {
  if (value === null) return 0
  try {
    return rationalToNumber(value)
  } catch {
    return 0
  }
}

export function mediaStateForVideo(video: HTMLVideoElement): { media: MediaState; valid: boolean } {
  const width = video.videoWidth
  const height = video.videoHeight
  const valid = Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
  return {
    media: { loaded: true, width: valid ? width : null, height: valid ? height : null },
    valid,
  }
}

export function setVideoCurrentTime(video: HTMLVideoElement, target: number | null): void {
  if (target === null) return
  try {
    video.currentTime = target
  } catch {
    // 无像素观测场景只验证阻断提示，不让示例定位失败覆盖既定分支。
  }
}

export function sampleTargetFor(
  value: RationalInput | null,
): { ok: true; target: number | null } | { ok: false; reason: string; prompt: string } {
  if (value === null) return { ok: true, target: null }
  try {
    const target = rationalToNumber(value)
    if (!Number.isFinite(target)) throw new RangeError('请求时间无效')
    return { ok: true, target }
  } catch {
    return {
      ok: false,
      reason: '请求时间格式无效',
      prompt: '无法判定展示帧：请求时间格式无效，未派发',
    }
  }
}

function positionBelongs(position: PositionResult | null, version: MediaVersion): boolean {
  return position?.ok === true && position.versionId === version.id && position.revision === version.revision
}

export function buildAttachGate(input: {
  media: MediaState
  locating: boolean
  selection: SelectionResult
  position: PositionResult | null
  version: MediaVersion
  config: FramePlayerConfig
}): { gate: AttachGateResult; positionBelongs: boolean } {
  const belongs = positionBelongs(input.position, input.version)
  const displayPrompt =
    input.position !== null && !input.position.ok
      ? input.position.userPrompt
      : input.position?.ok === true && !belongs
        ? '定位结果与当前版本不一致，请重新核对，未派发'
        : null
  const gate = evaluateAttachGate({
    mediaLoaded: input.media.loaded,
    width: input.media.width,
    height: input.media.height,
    locating: input.locating,
    selection: input.selection,
    displayConfirmed: belongs,
    displayPrompt,
    imageInputAvailable: input.config.imageInputAvailable,
    busy: input.config.busy,
    sending: input.config.sending,
    taskPaused: input.config.taskPaused,
  })
  return { gate, positionBelongs: belongs }
}

export function sliderState(
  version: MediaVersion,
  readbackSeconds: RationalInput | null,
  requestSeconds: RationalInput | null,
  position: PositionResult | null,
): { sliderValue: number; sliderMax: number } {
  const durationText = mappingDurationSeconds(version.mapping)
  const sliderMax = durationText === null ? 1 : Math.max(rationalToNumber(durationText), 0.001)
  const source =
    readbackSeconds ??
    requestSeconds ??
    (position?.ok === true ? position.exactPosition.readbackSeconds : null)
  return { sliderValue: Math.min(Math.max(numericOrZero(source), 0), sliderMax), sliderMax }
}

export function playerTimeText(
  position: PositionResult | null,
  readbackSeconds: RationalInput | null,
): string {
  if (position?.ok === true) return `${position.savedPlayerSeconds} s`
  const prefix = safePlayerSeconds(readbackSeconds) ?? '—'
  return `${prefix}${readbackSeconds === null ? '' : ' s'}`
}

export function markerText(version: MediaVersion, position: PositionResult | null): string {
  return `${version.marker}#${position?.ok === true ? position.frameIndex : '?'}`
}

export function buildAttachEvidenceHandler(
  gate: AttachGateResult,
  positionBelongs: boolean,
  position: PositionResult | null,
  version: MediaVersion,
  onAttach: (evidence: AttachEvidence) => void,
): () => void {
  return () => {
    if (!gate.enabled || !positionBelongs || position === null || !position.ok) return
    onAttach(buildAttachEvidence(position, version))
  }
}
