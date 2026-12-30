'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ensurePreviewProxy } from '../../../../../../lib/preview-client.ts'
import { frameAtTime } from '../../../../../../lib/editor-model.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import { coverageMessages, isReadyPreview, type PreviewView } from '../../../../../../lib/preview-model.ts'

function errorMessageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

function canEnsurePreview(canWrite: boolean, sourceId: string, sourceVersionId: string): boolean {
  return canWrite && sourceId !== '' && sourceVersionId !== ''
}

function sourceTargetOf(detail: EditorRevisionDetail | null): {
  sourceId: string
  sourceVersionId: string
} {
  if (!detail) return { sourceId: '', sourceVersionId: '' }
  const { assetId, versionId } = detail.preview.source
  return { sourceId: assetId, sourceVersionId: versionId }
}

function previewStatusOf(preview: PreviewView | null): string {
  return preview ? preview.state : 'idle'
}

function playbackUrlOf(preview: PreviewView | null): string {
  if (!preview || !preview.playback) return ''
  return preview.playback.url
}

function warningsOf(preview: PreviewView | null): string[] {
  if (!preview || !preview.coverage) return []
  return coverageMessages(preview.coverage)
}

function usePreviewProxy(assetsBase: string, sourceId: string, sourceVersionId: string, canEnsure: boolean) {
  const [preview, setPreview] = useState<PreviewView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const requestRef = useRef(0)
  const inFlightKeyRef = useRef<string | null>(null)
  const targetKey = `${assetsBase}\u0000${sourceId}\u0000${sourceVersionId}`
  const ensure = useCallback(() => {
    if (!canEnsure || inFlightKeyRef.current === targetKey) return
    const request = ++requestRef.current
    inFlightKeyRef.current = targetKey
    setBusy(true)
    setError(null)
    ensurePreviewProxy(assetsBase, sourceId, sourceVersionId)
      .then((response) => {
        if (requestRef.current === request) setPreview(response.preview)
      })
      .catch((cause: unknown) => {
        if (requestRef.current !== request) return
        setPreview(null)
        setError(errorMessageOf(cause, '预览代理生成失败'))
      })
      .finally(() => {
        if (requestRef.current !== request) return
        inFlightKeyRef.current = null
        setBusy(false)
      })
  }, [assetsBase, canEnsure, sourceId, sourceVersionId, targetKey])
  useEffect(() => {
    requestRef.current += 1
    inFlightKeyRef.current = null
    setPreview(null)
    setError(null)
    setBusy(false)
    if (canEnsure) ensure()
    return () => {
      requestRef.current += 1
      inFlightKeyRef.current = null
    }
  }, [canEnsure, ensure])
  return { preview, error, busy, ensure }
}

export function useEditorPreview(assetsBase: string, detail: EditorRevisionDetail | null, canWrite: boolean) {
  const [metadataReady, setMetadataReady] = useState(false)
  const [currentFrame, setCurrentFrame] = useState(0)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const { sourceId, sourceVersionId } = sourceTargetOf(detail)
  const proxy = usePreviewProxy(
    assetsBase,
    sourceId,
    sourceVersionId,
    canEnsurePreview(canWrite, sourceId, sourceVersionId),
  )
  const playbackUrl = playbackUrlOf(proxy.preview)
  const fps = detail ? detail.snapshot.source.fps : 30
  const frameCount = detail ? detail.snapshot.source.frameCount : 0
  const revision = detail ? detail.revision : null
  useEffect(() => {
    setCurrentFrame(0)
    const video = videoRef.current
    if (video) video.currentTime = 0
  }, [revision])
  useEffect(() => {
    setMetadataReady(false)
  }, [playbackUrl])
  const onTimeUpdate = useCallback(
    (seconds: number) => setCurrentFrame(frameAtTime(seconds, fps, frameCount)),
    [fps, frameCount],
  )
  useVideoClock(videoRef, metadataReady, onTimeUpdate)
  const seek = useCallback(
    (next: number) => {
      const video = videoRef.current
      if (!video || !metadataReady || next < 0 || next >= frameCount) return
      video.pause()
      video.currentTime = Math.round((next / fps) * 1e6) / 1e6
      onTimeUpdate(video.currentTime)
    },
    [fps, frameCount, metadataReady, onTimeUpdate],
  )
  const onLoadedMetadata = useCallback(() => setMetadataReady(true), [])
  return {
    preview: proxy.preview,
    ready: isReadyPreview(proxy.preview),
    playbackUrl,
    status: previewStatusOf(proxy.preview),
    warnings: warningsOf(proxy.preview),
    error: proxy.error,
    busy: proxy.busy,
    metadataReady,
    currentFrame,
    videoRef,
    ensure: proxy.ensure,
    seek,
    onTimeUpdate,
    onLoadedMetadata,
  }
}

function useVideoClock(
  videoRef: React.RefObject<HTMLVideoElement | null>,
  metadataReady: boolean,
  onTimeUpdate: (seconds: number) => void,
) {
  useEffect(() => {
    const video = videoRef.current
    if (!metadataReady || !video?.requestVideoFrameCallback) return
    const tick: VideoFrameRequestCallback = () => {
      // 代理帧的时间戳可能早于定位点，播放头始终按工程时钟换帧。
      onTimeUpdate(video.currentTime)
      handle = video.requestVideoFrameCallback(tick)
    }
    let handle = video.requestVideoFrameCallback(tick)
    return () => video.cancelVideoFrameCallback(handle)
  }, [metadataReady, onTimeUpdate, videoRef])
}
