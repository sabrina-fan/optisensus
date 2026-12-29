import { useState } from 'react'
import { useFrames } from './ui-ux-remake-frames.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import type { Project } from './ui-ux-remake-import-model.ts'
import type { useImport } from './ui-ux-remake-import-state.ts'
import css from './ui-ux-remake-import.module.css'

type Selection = Pick<ReturnType<typeof useImport>, 'index' | 'setIndex'>
type Props = { project: Project; state: Selection }

function Waveform({ project }: { project: Project }) {
  const sound = asRecord(project.map.sound)
  const samples = sound?.waveform
  if (!Array.isArray(samples) || !samples.length || samples.length > 2048 || sound?.hasAudio === false)
    return null
  if (!samples.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)) return null
  const peak = Math.max(...samples)
  if (!peak) return null
  return (
    <svg
      role="img"
      aria-label="工程记录波形"
      viewBox={`0 -50 ${samples.length} 100`}
      preserveAspectRatio="none"
    >
      <title>工程记录波形</title>
      <path d={samples.map((v, i) => `M${i + 0.5} ${(-46 * v) / peak}v${(92 * v) / peak}`).join(' ')} />
    </svg>
  )
}

function Timeline({ project, state, frame, seek }: Props & { frame: number; seek: (frame: number) => void }) {
  const frames = project.scenes.at(-1)!.end
  const shot = project.scenes[state.index]!
  const highlight = {
    left: (shot.start / frames) * 100 + '%',
    width: ((shot.end - shot.start) / frames) * 100 + '%',
  }
  return (
    <div className={css.timeline}>
      <Waveform project={project} />
      <span style={highlight} />
      <input
        aria-label="逐镜时间轴"
        type="range"
        min={0}
        max={frames - 1}
        value={frame}
        onChange={(e) => seek(e.target.valueAsNumber)}
      />
    </div>
  )
}

function clock(project: Project, duration: number) {
  const { fps, frames } = project.map
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0 || typeof frames !== 'number') return
  if (project.scenes.at(-1)!.end !== frames || Math.abs(duration * fps - frames) > 1) return
  if (!project.scenes.every((s, i) => s.start === (project.scenes[i - 1]?.end ?? 0))) return
  return fps
}

function usePlayback({ project, state, reviewed }: Props & { reviewed: boolean }) {
  const [frame, setFrame] = useState(project.scenes[state.index]!.start)
  const [fps, setFps] = useState<number>()
  const frames = useFrames(project, fps)
  const { video } = frames
  const { setIndex } = state
  function sync(next: number) {
    setFrame(next)
    const i = project.scenes.findIndex((s) => s.end > next)
    if (i >= 0) setIndex(i)
    return i
  }
  function seek(next: number) {
    frames.cancel()
    if (video.current && fps) video.current.currentTime = next / fps
    sync(next)
  }
  function select(i: number) {
    const start = project.scenes[i]!.start
    if (fps) seek(start)
    else {
      setIndex(i)
      setFrame(start)
    }
  }
  function follow() {
    const el = video.current
    if (!el || !fps || el.seeking || frames.pending.current !== null) return
    const next = Math.min(project.scenes.at(-1)!.end - 1, Math.floor(el.currentTime * fps + 0.0001))
    frames.record(sync(next))
  }
  function ready(el: HTMLVideoElement) {
    if (!reviewed) return
    const rate = clock(project, el.duration)
    if (!rate) return
    setFps(rate)
    if (frame) el.currentTime = frame / rate
  }
  return {
    frames,
    frame,
    fps,
    select,
    seek,
    follow,
    ready,
    failed: () => {
      frames.cancel()
      setFps(undefined)
    },
  }
}

export function ShotPlayer({
  project,
  state,
  src,
  reviewed,
}: Props & { src: string | undefined; reviewed: boolean }) {
  const { frames, frame, fps, select, seek, follow, ready, failed } = usePlayback({
    project,
    state,
    reviewed,
  })
  return (
    <>
      {src ? (
        <div className={css.screen}>
          <video
            onPointerDown={frames.takeOver}
            onKeyDown={frames.takeOver}
            onPlay={frames.takeOver}
            ref={frames.video}
            controls
            playsInline
            preload="metadata"
            aria-label="工程视频预览"
            src={src}
            onLoadedMetadata={(e) => ready(e.currentTarget)}
            onLoadedData={follow}
            onTimeUpdate={follow}
            onSeeked={follow}
            onError={failed}
          />
          <canvas hidden aria-hidden="true" ref={frames.cover} width={640} height={360} />
        </div>
      ) : (
        <p>暂无匹配的复核成片</p>
      )}
      {fps && <Timeline project={project} state={state} frame={frame} seek={seek} />}
      <ShotStrip
        project={project}
        state={state}
        fps={fps}
        select={select}
        frame={frame}
        canvases={frames.canvases}
      />
    </>
  )
}

function ShotStrip({
  project,
  state,
  fps,
  select,
  frame,
  canvases,
}: Props & {
  fps: number | undefined
  select: (i: number) => void
  frame: number
  canvases: ReturnType<typeof useFrames>['canvases']
}) {
  const { index } = state
  return (
    <nav aria-label="切换镜头">
      <div className={css.tabs}>
        <button disabled={!index} onClick={() => select(index - 1)}>
          上一镜
        </button>
        <span>
          第 {index + 1} 镜 / {project.scenes.length}
        </span>
        <button disabled={index >= project.scenes.length - 1} onClick={() => select(index + 1)}>
          下一镜
        </button>
        {fps && (
          <span>
            {(frame / fps).toFixed(2)} 秒 · {frame} 帧
          </span>
        )}
      </div>
      <div className={css.strip}>
        {project.scenes.map((s, i) => (
          <button key={i} aria-pressed={index === i} onClick={() => select(i)}>
            {fps && (
              <canvas
                aria-hidden="true"
                hidden
                width={192}
                height={108}
                ref={(node) => {
                  if (node) canvases.current.set(i, node)
                  else canvases.current.delete(i)
                }}
              />
            )}
            <span>
              {String(i + 1).padStart(2, '0')} · {s.heading || '未命名'}
            </span>
            {fps && <small>{(s.start / fps).toFixed(2)} 秒</small>}
          </button>
        ))}
      </div>
    </nav>
  )
}
