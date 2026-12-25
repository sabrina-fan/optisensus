'use client'

import { useEffect, useState } from 'react'
import { fetchDepthVideo } from '../../lib/depth-client.ts'
import type { DepthJob } from '../../lib/depth-types.ts'

export type DepthVideoState = {
  readonly state: 'idle' | 'loading' | 'ready' | 'error'
  readonly message: string
  readonly code?: string
  readonly url?: string
  readonly fileName?: string
  readonly frames?: number
  readonly intervalMs?: number
  readonly sha256?: string
  readonly bytes?: number
}

const IDLE_VIDEO: DepthVideoState = { state: 'idle', message: '' }

function videoKeyOf(job: DepthJob | null): string {
  if (!job || job.status !== 'succeeded' || !job.videoAvailable || job.result === null) return ''
  return `${job.id}:${job.result.depthVideo.sha256}`
}

export function useDepthVideo(
  workspaceId: string,
  workbench: string,
  projectId: string,
  job: DepthJob | null,
): DepthVideoState {
  const [video, setVideo] = useState<DepthVideoState>(IDLE_VIDEO)
  const videoKey = videoKeyOf(job)
  const jobId = job?.id ?? ''

  useEffect(() => {
    if (videoKey.length === 0 || projectId.length === 0) {
      setVideo(IDLE_VIDEO)
      return
    }
    let active = true
    let objectUrl: string | undefined
    setVideo({ state: 'loading', message: '正在加载深度视频…' })
    async function load() {
      const result = await fetchDepthVideo(workspaceId, workbench, projectId, jobId)
      if (!active) return
      if (!result.ok) {
        setVideo({
          state: 'error',
          code: result.error.code,
          message: `${result.error.message}（${result.error.code}）`,
        })
        return
      }
      objectUrl = URL.createObjectURL(result.value.blob)
      setVideo({
        state: 'ready',
        message: `深度视频就绪：${result.value.fileName} · ${result.value.frames} 帧 · 间隔 ${result.value.intervalMs} ms`,
        url: objectUrl,
        fileName: result.value.fileName,
        frames: result.value.frames,
        intervalMs: result.value.intervalMs,
        sha256: result.value.sha256,
        bytes: result.value.bytes.byteLength,
      })
    }
    void load()
    return () => {
      active = false
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl)
    }
  }, [videoKey, workspaceId, workbench, projectId, jobId])

  return video
}
