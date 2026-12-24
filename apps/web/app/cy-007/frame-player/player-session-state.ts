import { useRef, useState } from 'react'
import type { ObservedDisplay, PositionResult, RationalInput } from './positioning.ts'
import { EMPTY_MEDIA, type MediaState, type PlayerSessionRuntimeState } from './player-session-model.ts'

export function usePlayerSessionState(initialRequest: RationalInput | null): PlayerSessionRuntimeState {
  const [media, setMedia] = useState<MediaState>(EMPTY_MEDIA)
  const [locating, setLocating] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [requestSeconds, setRequestSeconds] = useState<RationalInput | null>(initialRequest)
  const [readbackSeconds, setReadbackSeconds] = useState<RationalInput | null>(null)
  const [observed, setObserved] = useState<ObservedDisplay | null>(null)
  const [position, setPosition] = useState<PositionResult | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const requestRef = useRef<RationalInput | null>(initialRequest)
  return {
    media,
    setMedia,
    locating,
    setLocating,
    playing,
    setPlaying,
    requestSeconds,
    setRequestSeconds,
    readbackSeconds,
    setReadbackSeconds,
    observed,
    setObserved,
    position,
    setPosition,
    videoRef,
    requestRef,
  }
}
