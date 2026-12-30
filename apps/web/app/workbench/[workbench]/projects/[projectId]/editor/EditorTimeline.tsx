'use client'

import { EditorSoundTrack } from './EditorSoundTrack.tsx'
import { AssetPicture } from '../../../../cy-start/AssetPicture.tsx'
import { ResizablePanel } from '@optisensus/ui'
import {
  createContext,
  useContext,
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  useMemo,
  type DragEvent,
} from 'react'
import type { EditorAssetOption } from '../../../../../../lib/editor-model.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import type { useEditorPreview } from './use-editor-preview.ts'
import type { EditorWorkspaceState } from './use-editor-workspace.ts'
import styles from './timeline.module.css'

import type { HandoffView } from '../../../../../../lib/editor-delivery-types.ts'
import { navigationShots } from './book-shots.ts'

export const PreviewHandoffs = createContext<readonly HandoffView[]>([])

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

type Interval = { fromFrame: number; toFrame: number; text?: string }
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
  return ranges.map(({ fromFrame, toFrame, text }, i) => (
    <span
      key={i}
      style={{ left: (fromFrame / count) * 100 + '%', width: ((toFrame - fromFrame) / count) * 100 + '%' }}
    >
      {text && text + ' · '}
      {fromFrame}–{toFrame}
    </span>
  ))
}

function ShotList({ detail, preview }: Pick<TimelineProps, 'detail' | 'preview'>) {
  const { fps } = detail.snapshot.source
  const handoffs = useContext(PreviewHandoffs)
  const shots = useMemo(
    () =>
      navigationShots(detail, handoffs).map((segment) => ({
        ...segment,
        caption: detail.snapshot.subtitles.find(
          (sub) => sub.fromFrame <= segment.fromFrame && segment.fromFrame < sub.toFrame,
        )?.text,
      })),
    [detail, handoffs],
  )
  return (
    <nav className={styles.shots} aria-label="镜头列表">
      {shots.map(({ asset, fromFrame, toFrame, caption, nodeId, instance }, index) => {
        return (
          <button
            key={index}
            type="button"
            aria-label={'定位镜头 ' + (index + 1) + ' · ' + asset.name}
            aria-current={
              preview.currentFrame >= fromFrame && preview.currentFrame < toFrame ? 'true' : undefined
            }
            disabled={!preview.metadataReady}
            onClick={() => preview.seek(fromFrame)}
          >
            <span>
              {String(index + 1).padStart(2, '0')}　{(fromFrame / fps).toFixed(3)} s
            </span>
            <strong>
              {nodeId && shots.filter((shot) => shot.fromFrame === fromFrame).length > 1
                ? nodeId + '/' + instance
                : caption || asset.name}
            </strong>
          </button>
        )
      })}
    </nav>
  )
}

export function TimelineAssets({ tools, detail, preview, base }: TimelineProps & { base: string }) {
  if (!tools) return null
  const { fps, frameCount, asset: source } = detail.snapshot.source
  return (
    <ResizablePanel title="工程素材" defaultWidth={200} minWidth={180} maxWidth={280}>
      <ShotList detail={detail} preview={preview} />
      <div className={styles.assets} aria-label="可插入素材">
        {tools.assets.map((asset) => (
          <button
            key={asset.versionId}
            type="button"
            title="拖到画面轨或点按插入目标图层"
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

function pictureRows({ detail, tools }: Pick<TimelineProps, 'detail' | 'tools'>) {
  const entries = tools?.draft.replacements ?? detail.snapshot.replacements
  const rows = (detail.layers ?? []).map((layer) => ({
    layer,
    clips: entries.filter(
      (entry) =>
        (entry.nodeId ?? 'video-main') === layer.nodeId && (entry.instance ?? 'main') === layer.instance,
    ),
  }))
  return rows.filter((row) => row.clips.length > 0 || row.layer.zIndex === 0)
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
        {pictureRows({ detail, tools }).map(({ layer, clips }) => (
          <div key={layer.zIndex} className={styles.pictureRow} title={layer.label}>
            <Clips ranges={clips} count={frameCount} />
          </div>
        ))}
      </div>
      <div className={styles.track}>
        <Clips ranges={subtitles} count={frameCount} />
      </div>
      <div className={styles.audio}>{detail.snapshot.audio.fileName}</div>
      <EditorSoundTrack count={frameCount} />
      <i className={styles.cursor} style={{ left: (preview.currentFrame / frameCount) * 100 + '%' }} />
      {hover !== null && (
        <i className={styles.target} style={{ left: (hover / frameCount) * 100 + '%' }}>
          {hover}
        </i>
      )}
    </>
  )
}

function Transport({ preview }: { preview: TimelineProps['preview'] }) {
  const { videoRef, metadataReady } = preview
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const sync = () => setPlaying(!video.paused)
    sync()
    video.addEventListener('play', sync)
    video.addEventListener('pause', sync)
    return () => {
      video.removeEventListener('play', sync)
      video.removeEventListener('pause', sync)
    }
  }, [videoRef, metadataReady])
  function toggle() {
    const video = videoRef.current
    if (!video) return
    setFailed(false)
    if (video.paused)
      void video.play().catch(() => {
        if (video.error) setFailed(true)
      })
    else video.pause()
  }
  return (
    <>
      <button
        className={styles.play}
        type="button"
        aria-label={playing ? '暂停工程预览' : '播放工程预览'}
        disabled={!metadataReady}
        onClick={toggle}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
          <path d={playing ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M3 1l11 7-11 7z'} />
        </svg>
      </button>
      {failed && <span role="alert">无法播放，请刷新预览。</span>}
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
  const laneWidth = useMemo(() => ({ width: zoom * 100 + '%' }), [zoom])
  const { seek } = preview
  return (
    <section className={styles.timeline} aria-label="工程时间轴">
      <div className={styles.bar}>
        <strong>时间轴</strong>
        <Transport preview={preview} />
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
      <div className={styles.tracks}>
        <TrackLabels detail={detail} tools={tools} />
        <div ref={scroll} className={styles.scroll}>
          <div className={styles.lanes} style={laneWidth}>
            <input
              type="range"
              aria-label="工程播放头"
              aria-valuetext={frame + ' 帧，共 ' + frameCount + ' 帧'}
              min={0}
              max={frameCount - 1}
              value={frame}
              disabled={!preview.metadataReady}
              onChange={(event) => seek(event.currentTarget.valueAsNumber)}
            />
            <TimelineTracks detail={detail} preview={preview} tools={tools} />
          </div>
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

function TrackLabels({ detail, tools }: Pick<TimelineProps, 'detail' | 'tools'>) {
  return (
    <div className={styles.labels}>
      <div>
        {pictureRows({ detail, tools }).map(({ layer }) => (
          <div key={layer.zIndex} className={styles.pictureRow}>
            {layer.zIndex === 0 ? '画面' : layer.label}
          </div>
        ))}
      </div>
      <span>字幕</span>
      <span>原音轨</span>
      <span>音效</span>
    </div>
  )
}
