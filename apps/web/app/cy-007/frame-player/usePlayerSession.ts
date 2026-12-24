import type { AttachEvidence, MediaVersion, SelectionResult } from './positioning.ts'
import {
  buildAttachEvidenceHandler,
  buildAttachGate,
  markerText,
  playerTimeText,
  sliderState,
  type PlayerSession,
} from './player-session-model.ts'
import { usePlayerRuntime } from './use-player-runtime.ts'
import { usePlayerSessionState } from './player-session-state.ts'
import type { FramePlayerConfig } from './samples.ts'

export type { PlayerSession } from './player-session-model.ts'

export function usePlayerSession(
  version: MediaVersion,
  selection: Extract<SelectionResult, { ok: true }>,
  config: FramePlayerConfig,
  onAttach: (evidence: AttachEvidence) => void,
): PlayerSession {
  const state = usePlayerSessionState(config.sampleRequestSeconds)
  const { controls } = usePlayerRuntime(version, config, state)
  const { media, locating, playing, requestSeconds, readbackSeconds, observed, position, videoRef } = state
  const attach = buildAttachGate({ media, locating, selection, position, version, config })
  const slider = sliderState(version, readbackSeconds, requestSeconds, position)
  const handleAttach = buildAttachEvidenceHandler(
    attach.gate,
    attach.positionBelongs,
    position,
    version,
    onAttach,
  )
  return {
    videoRef,
    media,
    locating,
    playing,
    requestSeconds,
    readbackSeconds,
    observed,
    position,
    gate: attach.gate,
    playerTimeText: playerTimeText(position, readbackSeconds),
    markerText: markerText(version, position),
    sliderValue: slider.sliderValue,
    sliderMax: slider.sliderMax,
    togglePlayback: controls.togglePlayback,
    handleSliderChange: controls.handleSliderChange,
    handleAttach,
    handleLoadedMetadata: controls.handleLoadedMetadata,
    handlePlay: controls.handlePlay,
    handlePause: controls.handlePause,
    handleEnded: controls.handleEnded,
    handleError: controls.handleError,
  }
}
