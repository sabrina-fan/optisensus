import { useEffect, useRef } from 'react'
import { MediaControlRuntime } from './media-control-runtime.ts'
import { ObservationRuntime } from './observation-runtime.ts'
import type { PlayerSessionRuntimeState } from './player-session-model.ts'
import type { MediaVersion } from './positioning.ts'
import type { FramePlayerConfig } from './samples.ts'

export function usePlayerRuntime(
  version: MediaVersion,
  config: FramePlayerConfig,
  state: PlayerSessionRuntimeState,
) {
  const observationRef = useRef<ObservationRuntime | null>(null)
  const observation = observationRef.current ?? new ObservationRuntime({ version, config, state })
  observationRef.current = observation

  const controlsRef = useRef<MediaControlRuntime | null>(null)
  const controls = controlsRef.current ?? new MediaControlRuntime({ config, state, observation })
  controlsRef.current = controls

  observation.update(version, config)
  controls.update(config)

  useEffect(() => {
    controls.mount()
    return () => controls.unmount()
  }, [controls])

  return { observation, controls }
}
