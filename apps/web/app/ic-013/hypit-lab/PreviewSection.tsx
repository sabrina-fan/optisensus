'use client'

import type { CSSProperties } from 'react'
import { motionStateAt } from './svml-motion.ts'
import type { PreviewClip, PreviewProject } from './svml-types.ts'
import type { CompileOutcome, CompileState } from './use-compile-lab.ts'
import styles from './HypitLab.module.css'

const PREVIEW_SCALE = 0.375
const CHINESE_FONT_STACK =
  '"Noto Sans CJK SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'

function treatmentStyle(recipe: Record<string, string> | undefined): CSSProperties {
  const style: CSSProperties = {}
  if (recipe === undefined) return style
  if (recipe['frame-paint'] !== undefined) style.background = recipe['frame-paint']
  if (recipe.clip === 'rounded') style.borderRadius = '12px'
  if (recipe.clip === 'frame') {
    style.border = `${recipe['border-width'] ?? '2'}px solid ${recipe['border-color'] ?? '#ffffff'}`
    style.boxSizing = 'border-box'
  }
  return style
}

function clipStyle(clip: PreviewClip, project: PreviewProject, frame: number): CSSProperties {
  const style: CSSProperties = {
    ...treatmentStyle(project.recipes[clip.treatment]),
    left: `${clip.frame.left}%`,
    top: `${clip.frame.top}%`,
    width: `${clip.frame.right - clip.frame.left}%`,
    height: `${clip.frame.bottom - clip.frame.top}%`,
    zIndex: clip.z,
  }
  const poses = clip.motionId === undefined ? [] : (project.motions[clip.motionId] ?? [])
  if (poses.length > 0) {
    const motion = motionStateAt(poses, frame, project.timeline.frameCount)
    style.opacity = motion.opacity
    style.transform = `translateY(${motion.y * PREVIEW_SCALE}px)`
  }
  return style
}

function orderedClips(project: PreviewProject): PreviewClip[] {
  const tracks = new Map(project.tracks.map((track) => [track.id, track]))
  const clips: PreviewClip[] = []
  for (const trackId of project.film.trackIds) {
    const track = tracks.get(trackId)
    if (track !== undefined) clips.push(...track.clips)
  }
  return clips
}

function PreviewClipImage({
  clip,
  project,
  frame,
}: {
  clip: PreviewClip
  project: PreviewProject
  frame: number
}) {
  const src = `/ic-013/fixtures/project/${clip.imageSrc.replace(/^\.\//u, '')}`
  return (
    <img
      className={styles.previewClip}
      data-testid="hypit-preview-card"
      data-clip-id={clip.id}
      data-slot={clip.slot}
      src={src}
      alt={`片段 ${clip.id} 合成卡片`}
      style={clipStyle(clip, project, frame)}
    />
  )
}

function PreviewStage({ outcome, frame }: { outcome: CompileOutcome; frame: number }) {
  const project = outcome.project
  const clips = orderedClips(project)
  return (
    <div
      className={styles.previewStage}
      data-testid="hypit-preview"
      data-published="true"
      data-scenario={outcome.scenario}
      data-frame={frame}
      style={{ background: project.film.background }}
    >
      {clips.map((clip) => (
        <PreviewClipImage key={clip.id} clip={clip} project={project} frame={frame} />
      ))}
      <div
        className={styles.previewCaption}
        data-testid="hypit-preview-caption"
        data-font-stack={CHINESE_FONT_STACK}
        style={{ fontFamily: CHINESE_FONT_STACK }}
      >
        Hypit 合成渲染 · 内部验证
      </div>
    </div>
  )
}

function PreviewControls({
  outcome,
  frame,
  onFrameChange,
}: {
  outcome: CompileOutcome
  frame: number
  onFrameChange: (frame: number) => void
}) {
  const project = outcome.project
  return (
    <div className={styles.previewMeta}>
      <h3>合成预览 · {outcome.scenario}</h3>
      <p className={styles.monoSmall}>
        {project.canvas.width}×{project.canvas.height} · {project.clock.frameRate}fps ·{' '}
        {project.timeline.frameCount} 帧 · {project.timeline.durationSeconds}s · {project.tracks.length} 轨道
      </p>
      <label className={styles.inlineLabel}>
        预览帧
        <input
          type="range"
          data-testid="hypit-preview-frame"
          min={0}
          max={project.timeline.frameCount - 1}
          value={frame}
          onChange={(event) => onFrameChange(Number(event.target.value))}
        />
        <span className={styles.monoSmall}>{frame}</span>
      </label>
      <p className={styles.hint}>
        中文字体栈：{CHINESE_FONT_STACK}。此画面为浏览器内合成预览（CSS + 合成 PNG 卡片）；实际 Linux Chromium
        截帧与 FFmpeg H.264/AAC 成片由 API/CLI 引擎生成，并在干净 Linux 容器中验证。
      </p>
    </div>
  )
}

function BlockedPreview({ state }: { state: CompileState }) {
  let message = '选择场景并运行编译检查后显示合成预览。'
  if (state.status === 'loading') message = '正在校验项目，暂不发布预览。'
  const diagnostic = state.diagnostic
  if (diagnostic !== undefined) message = `${diagnostic.code} · ${diagnostic.message}；未发布预览或残片。`
  return (
    <div
      className={styles.previewBlocked}
      data-testid="hypit-preview"
      data-published="false"
      data-state={state.status}
    >
      <strong>预览未发布</strong>
      <p>{message}</p>
    </div>
  )
}

export function PreviewSection({
  state,
  frame,
  onFrameChange,
}: {
  state: CompileState
  frame: number
  onFrameChange: (frame: number) => void
}) {
  const outcome = state.outcome
  const ready = state.status === 'ready' && outcome !== undefined && outcome.gate.ok
  return (
    <section className={styles.panel} data-testid="hypit-preview-panel">
      <div className={styles.panelHeader}>
        <div>
          <h2>4 · 中文字体合成预览</h2>
          <p className={styles.hint}>
            仅当编译与槽位校验通过后才显示预览；样例失败或越界时不渲染、不导出，避免发布残片。
          </p>
        </div>
      </div>
      {ready ? (
        <div className={styles.previewLayout}>
          <PreviewStage outcome={outcome} frame={frame} />
          <PreviewControls outcome={outcome} frame={frame} onFrameChange={onFrameChange} />
        </div>
      ) : (
        <BlockedPreview state={state} />
      )}
    </section>
  )
}
