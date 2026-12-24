import type { CanvasFramePosition, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { BusyState } from './canvas-archive-model.ts'
import type { CanvasFrame } from './use-canvas-frame.ts'
import styles from './CanvasArchive.module.css'

const POSITION_OPTIONS: readonly { value: CanvasFramePosition; label: string }[] = [
  { value: 'first', label: '首帧' },
  { value: 'last', label: '尾帧' },
  { value: 'current', label: '当前帧' },
]

type FrameVideoNodes = CanvasProject['document']['nodes']

function FrameResult({ frame }: { frame: NonNullable<CanvasFrame['status']['result']> }) {
  return (
    <dl
      className={styles.frameResult}
      data-testid="canvas-frame-result"
      data-node-id={frame.nodeId}
      data-edge-id={frame.edgeId}
      data-position={frame.position}
      data-frame-index={String(frame.frameIndex)}
      data-time-seconds={String(frame.timeSeconds)}
      data-fps={String(frame.fps)}
      data-mime-type={frame.mimeType}
      data-bytes={String(frame.bytes)}
      data-sha256={frame.sha256}
      data-width={String(frame.width)}
      data-height={String(frame.height)}
      data-preview-mapped={String(frame.previewMapped)}
    >
      <div>
        <dt>输出节点</dt>
        <dd className={styles.mono}>{frame.nodeId}</dd>
      </div>
      <div>
        <dt>来源连线</dt>
        <dd className={styles.mono}>{frame.edgeId}</dd>
      </div>
      <div>
        <dt>帧号 / 时间</dt>
        <dd>
          帧 {frame.frameIndex} · {frame.timeSeconds} 秒 · {frame.fps} fps
        </dd>
      </div>
      <div>
        <dt>输出格式</dt>
        <dd>
          {frame.mimeType} · {frame.width}×{frame.height} · {frame.bytes} B
        </dd>
      </div>
      <div className={styles.frameDigest}>
        <dt>SHA-256</dt>
        <dd className={styles.mono}>{frame.sha256}</dd>
      </div>
    </dl>
  )
}

function SourceField(props: { videos: FrameVideoNodes; frame: CanvasFrame; disabled: boolean }) {
  return (
    <label className={styles.frameField} htmlFor="canvas-frame-source">
      来源视频
      <select
        id="canvas-frame-source"
        className={styles.select}
        data-testid="canvas-frame-source"
        value={props.frame.sourceNodeId}
        onChange={(event) => props.frame.setSourceNodeId(event.target.value)}
        disabled={props.disabled}
      >
        {props.videos.map((node) => (
          <option key={node.id} value={node.id}>
            {node.id} · {node.title}
          </option>
        ))}
      </select>
    </label>
  )
}

function PositionField(props: { frame: CanvasFrame; disabled: boolean }) {
  return (
    <label className={styles.frameField} htmlFor="canvas-frame-position">
      取帧位置
      <select
        id="canvas-frame-position"
        className={styles.select}
        data-testid="canvas-frame-position"
        value={props.frame.position}
        onChange={(event) => props.frame.setPosition(event.target.value as CanvasFramePosition)}
        disabled={props.disabled}
      >
        {POSITION_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function TimeField(props: { frame: CanvasFrame; disabled: boolean }) {
  return (
    <label className={styles.frameField} htmlFor="canvas-frame-time">
      播放时间（秒）
      <input
        id="canvas-frame-time"
        className={styles.numberInput}
        data-testid="canvas-frame-time"
        type="number"
        step="0.001"
        min="0"
        value={props.frame.timeDraft}
        onChange={(event) => props.frame.setTimeDraft(event.target.value)}
        disabled={props.disabled || props.frame.position !== 'current'}
      />
    </label>
  )
}

function FrameControls(props: {
  videos: FrameVideoNodes
  frame: CanvasFrame
  disabled: boolean
  busy: BusyState
}) {
  return (
    <div className={styles.frameControls}>
      <SourceField videos={props.videos} frame={props.frame} disabled={props.disabled} />
      <PositionField frame={props.frame} disabled={props.disabled} />
      <TimeField frame={props.frame} disabled={props.disabled} />
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="canvas-frame-capture"
        onClick={() => void props.frame.handleCapture()}
        disabled={props.disabled}
      >
        {props.busy === 'frame' ? '正在取帧…' : '生成 PNG 节点'}
      </button>
    </div>
  )
}

export function CanvasFramePanel(props: {
  canvas: CanvasProject
  canWrite: boolean
  busy: BusyState
  frame: CanvasFrame
}) {
  const { canvas, canWrite, busy, frame } = props
  const videos = canvas.document.nodes.filter((node) => node.type === 'video')
  const disabled = !canWrite || busy !== null
  return (
    <section className={styles.subPanel} data-testid="canvas-frame-panel">
      <h3>取帧生成 PNG 节点</h3>
      <p className={styles.hint}>
        从视频节点提取首帧、尾帧或当前播放时间帧，生成带来源连线的 PNG 图片节点；无法定位时不创建空节点。
      </p>
      {videos.length === 0 ? (
        <p className={styles.empty} data-testid="canvas-frame-no-video">
          当前画布没有视频节点，无法取帧。
        </p>
      ) : (
        <FrameControls videos={videos} frame={frame} disabled={disabled} busy={busy} />
      )}
      <p
        className={frame.status.state === 'error' ? styles.errorText : styles.status}
        data-testid="canvas-frame-status"
        data-state={frame.status.state}
        data-code={frame.status.code ?? ''}
      >
        {frame.status.message || '例如 25 fps 视频的 0.750 秒命中第 18 帧。'}
      </p>
      {frame.status.result ? <FrameResult frame={frame.status.result} /> : null}
    </section>
  )
}
