'use client'

import { AssetPicture } from '../../../../cy-start/AssetPicture.tsx'
import { ResizablePanel } from '@optisensus/ui'
import { useState, useRef, useLayoutEffect, type DragEvent } from 'react'
import type { EditorAssetOption } from '../../../../../../lib/editor-model.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import type { useEditorPreview } from './use-editor-preview.ts'
import type { EditorWorkspaceState } from './use-editor-workspace.ts'
import styles from './timeline.module.css'

export type TimelineTools = {
  assets: readonly EditorAssetOption[]
  draft: EditorWorkspaceState['draft']
  insert: EditorWorkspaceState['addReplacement']
}

type TimelineProps = {
  detail: EditorRevisionDetail
  preview: ReturnType<typeof useEditorPreview>
  tools: TimelineTools | undefined
}

type Interval = { fromFrame: number; toFrame: number }
const assetType = 'application/x-optisensus-cy-asset'

function snappedFrame(event: DragEvent<HTMLElement>, count: number, ranges: readonly Interval[]) {
  const { left, width } = event.currentTarget.getBoundingClientRect()
  const position = ((event.clientX - left) * count) / width
  let frame = Math.round(position)
  let threshold = (8 * count) / width
  for (const range of ranges) {
    for (const edge of [range.fromFrame, range.toFrame]) {
      const distance = Math.abs(edge - position)
      if (edge < count && distance < threshold) {
        threshold = distance
        frame = edge
      }
    }
  }
  return Math.max(0, Math.min(count - 1, frame))
}

function Clips({ ranges, count }: { ranges: readonly Interval[]; count: number }) {
  return ranges.map(({ fromFrame, toFrame }, i) => (
    <span
      key={i}
      style={{ left: (fromFrame / count) * 100 + '%', width: ((toFrame - fromFrame) / count) * 100 + '%' }}
    >
      {fromFrame}–{toFrame}
    </span>
  ))
}

export function TimelineAssets({ tools, detail, preview, base }: TimelineProps & { base: string }) {
  if (!tools) return null
  const { fps, frameCount, asset: source } = detail.snapshot.source
  return (
    <ResizablePanel title="工程素材" defaultWidth={200} minWidth={180} maxWidth={280}>
      <div className={styles.assets}>
        <small>拖到画面轨，或点按插入。保存后更新预览。</small>
        {tools.assets.map((asset) => (
          <button
            key={asset.versionId}
            type="button"
            draggable
            aria-label={'插入 ' + asset.name}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'copy'
              event.dataTransfer.setData(assetType, asset.id)
            }}
            onClick={() => tools.insert(asset, fps, frameCount, preview.currentFrame)}
          >
            <AssetPicture
              base={base}
              assetId={asset.id}
              versionId={asset.versionId}
              kind={asset.kind}
              name={asset.name}
              {...(asset.versionId === source.versionId ? { playback: preview.playbackUrl } : {})}
            />
            <span>{asset.name}</span>
          </button>
        ))}
      </div>
    </ResizablePanel>
  )
}

function TimelineTracks({ detail, preview, tools }: TimelineProps) {
  const { fps, frameCount } = detail.snapshot.source
  const { replacements, subtitles } = tools?.draft ?? detail.snapshot
  const [hover, setHover] = useState<number | null>(null)
  function dragFrame(event: DragEvent<HTMLElement>) {
    return snappedFrame(event, frameCount, [...replacements, ...subtitles])
  }
  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setHover(null)
    const asset = tools?.assets.find((item) => item.id === event.dataTransfer.getData(assetType))
    if (asset) tools?.insert(asset, fps, frameCount, dragFrame(event))
  }
  return (
    <>
      <div
        className={styles.track}
        data-track="picture"
        onDragOver={(event) => {
          if (!tools || !event.dataTransfer.types.includes(assetType)) return
          event.preventDefault()
          setHover(dragFrame(event))
        }}
        onDragLeave={() => setHover(null)}
        onDrop={drop}
      >
        画面
        <Clips ranges={replacements} count={frameCount} />
      </div>
      <div className={styles.track}>
        字幕
        <Clips ranges={subtitles} count={frameCount} />
      </div>
      <div className={styles.audio}>原音轨</div>
      <i className={styles.cursor} style={{ left: (preview.currentFrame / frameCount) * 100 + '%' }} />
      {hover !== null && (
        <i className={styles.target} style={{ left: (hover / frameCount) * 100 + '%' }}>
          {hover}
        </i>
      )}
    </>
  )
}

export function EditorTimeline({ detail, preview, tools }: TimelineProps) {
  const [zoom, setZoom] = useState(1)
  const { fps, frameCount } = detail.snapshot.source
  const frame = preview.currentFrame
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = scroll.current
    if (!el) return
    const x = (el.scrollWidth * frame) / frameCount
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth) el.scrollLeft = x - el.clientWidth / 2
  }, [frame, frameCount, zoom])
  function seek(next: number) {
    const video = preview.videoRef.current
    if (!video || !preview.metadataReady) return
    video.pause()
    video.currentTime = Math.round((next / fps) * 1e6) / 1e6
    preview.onTimeUpdate(video.currentTime)
  }
  return (
    <section className={styles.timeline} aria-label="工程时间轴">
      <div className={styles.bar}>
        <strong>时间轴</strong>
        <output>
          {frame} 帧 · {(frame / fps).toFixed(3)} s · {fps} fps
        </output>
        <button type="button" disabled={!preview.metadataReady || !frame} onClick={() => seek(frame - 1)}>
          上一帧
        </button>
        <button
          type="button"
          disabled={!preview.metadataReady || frame >= frameCount - 1}
          onClick={() => seek(frame + 1)}
        >
          下一帧
        </button>
        <TimelineZoom zoom={zoom} setZoom={setZoom} />
      </div>
      <div ref={scroll} className={styles.scroll}>
        <div className={styles.lanes} style={{ width: zoom * 100 + '%' }}>
          <input
            type="range"
            aria-label="工程播放头"
            min={0}
            max={frameCount - 1}
            value={frame}
            disabled={!preview.metadataReady}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)}
          />
          <TimelineTracks detail={detail} preview={preview} tools={tools} />
        </div>
      </div>
    </section>
  )
}

function TimelineZoom({ zoom, setZoom }: { zoom: number; setZoom: (zoom: number) => void }) {
  return (
    <div className={styles.zoom}>
      <button type="button" aria-label="缩小时间轴" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>
        −
      </button>
      <span>{zoom * 100}%</span>
      <button type="button" aria-label="放大时间轴" disabled={zoom === 8} onClick={() => setZoom(zoom * 2)}>
        ＋
      </button>
    </div>
  )
}
