'use client'

import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { VideoNotice } from '../../../../../../lib/video-generation-types.ts'

export type VideoSession = {
  workbench: 'ic' | 'cy'
  workspaceId: string
  projectId: string
  canWrite: boolean
  notice: VideoNotice | null
  busyKey: string | null
  setNotice: Dispatch<SetStateAction<VideoNotice | null>>
  setBusyKey: Dispatch<SetStateAction<string | null>>
  inFlightRef: { current: Set<string> }
}

export function useVideoSession(
  workspaceId: string,
  projectId: string,
  canWrite: boolean,
  workbench: 'ic' | 'cy',
): VideoSession {
  const [notice, setNotice] = useState<VideoNotice | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const inFlightRef = useRef(new Set<string>())
  return {
    workspaceId,
    workbench,
    projectId,
    canWrite,
    notice,
    busyKey,
    setNotice,
    setBusyKey,
    inFlightRef,
  }
}
