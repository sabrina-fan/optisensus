import { useState, useEffect, useRef } from 'react'
import type { EditorLayer, EditorReplacement } from '../../../../../../lib/editor-types.ts'

export function useLayerVideo(replacement: EditorReplacement, frame: number, fps: number) {
  const ref = useRef<HTMLVideoElement | null>(null)
  const [durationFrames, setDurationFrames] = useState<number | undefined>()
  const sourceIn = replacement.sourceIn ?? 0
  const sourceFrames = durationFrames === undefined ? undefined : (replacement.sourceFrames ?? durationFrames)
  const endMode = replacement.endMode ?? 'loop'
  useEffect(() => {
    const video = ref.current
    if (!video || !Number.isFinite(video.duration)) return
    const offset = Math.max(0, frame - replacement.fromFrame)
    let target = sourceIn + offset
    if (sourceFrames !== undefined && sourceFrames > 0) {
      if (endMode === 'hold') {
        target = Math.min(sourceIn + offset, Math.max(sourceIn, sourceFrames - 1))
      } else {
        const span = Math.max(1, sourceFrames - sourceIn)
        target = sourceIn + (offset % span)
      }
    }
    const seconds = Math.max(0, target / fps)
    const bounded = Math.min(seconds, Math.max(0, video.duration - 1 / fps))
    if (Math.abs(video.currentTime - bounded) > 0.001) video.currentTime = bounded
  }, [endMode, fps, frame, replacement.fromFrame, sourceFrames, sourceIn])

  return {
    ref,
    preload: 'auto',
    onLoadedMetadata: (event: React.SyntheticEvent<HTMLVideoElement>) =>
      setDurationFrames(Math.max(1, Math.round(event.currentTarget.duration * fps))),
  }
}

export function layerAttributes(layer: EditorLayer, replacement: EditorReplacement) {
  const { x, y, width, height } = layer.layout
  const style: React.CSSProperties & { '--focus': string } = {
    left: x + '%',
    top: y + '%',
    width: width + '%',
    height: height + '%',
    '--focus': (replacement.x ?? 50) + '% ' + (replacement.y ?? 50) + '%',
  }
  return {
    style,
    'data-asset-id': replacement.asset.assetId,
    'data-node-id': replacement.nodeId,
    'data-instance': replacement.instance,
    'data-layer-label': layer.label,
    'data-contain': layer.zIndex === 0 && replacement.x === undefined && replacement.y === undefined,
    'data-focus-x': replacement.x ?? 50,
    'data-focus-y': replacement.y ?? 50,
  }
}

export type LayerItem = { layer: EditorLayer; replacement: EditorReplacement; fps: number; badge: boolean }
