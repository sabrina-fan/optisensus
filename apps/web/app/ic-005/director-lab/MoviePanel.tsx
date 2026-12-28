'use client'
import { useState, useEffect } from 'react'
import { movieSize } from './movie.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import { cameraCapturePlan } from './project.ts'
import type { LabNode } from './model.ts'
import styles from './DirectorLab.module.css'

function MovieDownload({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const file = URL.createObjectURL(blob)
    setUrl(file)
    return () => URL.revokeObjectURL(file)
  }, [blob])
  return url ? (
    <a href={url} download="分镜.mp4">
      下载 MP4
    </a>
  ) : null
}
export function MoviePanel({ controller: c }: { controller: DirectorLabController }) {
  const settings = useFormat()
  const { fps, short, ratio, x, y } = settings
  const plan = cameraCapturePlan(c.project, c.project.activeCameraId)
  const [w, h] =
    ratio === 'camera'
      ? [plan.width, plan.height]
      : ratio === 'custom'
        ? [Number(x), Number(y)]
        : ratio.split(':').map(Number)
  const format = movieSize(w!, h!, short, fps)
  const { movie, written, text, run } = c.video
  const blocked = c.capturing || !!c.captureBlockedReason || !c.stageReady
  return (
    <section className={styles.sidePanel} data-testid="director-movie">
      <h3>导出动态分镜</h3>
      <VideoSettings {...settings} />
      <p>{format ? movieSummary(plan.camera.name, format, c.motion.frames) : '画幅超出范围，请调整比例'}</p>
      <div className={styles.buttonRow}>
        <button
          className={styles.secondaryButton}
          type="button"
          disabled={!format || blocked}
          onClick={() => {
            c.motion.pause()
            if (format) void run(format)
          }}
        >
          导出 MP4
        </button>
        {movie && (
          <>
            <span>
              已生成 v{movie.project.revision} · {movie.width} × {movie.height} · {movie.fps} FPS
            </span>
            <MovieDownload blob={movie.blob} />
            <button
              className={styles.secondaryButton}
              type="button"
              disabled={written || blocked}
              onClick={() => void run()}
            >
              写回视频节点
            </button>
          </>
        )}
      </div>
      <p role="status">{text || '视频在本机编码，仅写回时保存到画布。'}</p>
    </section>
  )
}

export function MovieNode({ node }: { node: LabNode }) {
  const meta = node.metadata
  const src = meta.dataUrl
  if (
    node.type !== 'video' ||
    meta.derivedKind !== 'director-movie' ||
    typeof src !== 'string' ||
    !/^data:video\/mp4;base64,[a-zA-Z0-9+/]+=*$/u.test(src)
  )
    return null
  return (
    <article data-testid="director-movie-node" className={styles.sidePanel}>
      <strong>{node.title}</strong>
      <video src={src} controls preload="metadata" width="100%" aria-label={node.title} />
      <a href={src} download={node.title}>
        下载分镜视频
      </a>
    </article>
  )
}

function useFormat() {
  const [short, size] = useState(720)
  const [fps, rate] = useState(24)
  const [ratio, choose] = useState('camera')
  const [x, setX] = useState('1')
  const [y, setY] = useState('1')

  return { short, size, fps, rate, ratio, choose, x, y, setX, setY }
}
function VideoSettings({
  short,
  size,
  fps,
  rate,
  ratio,
  choose,
  x,
  y,
  setX,
  setY,
}: ReturnType<typeof useFormat>) {
  return (
    <div className={styles.buttonRow}>
      <label>
        分辨率{' '}
        <select value={short} onChange={(e) => size(Number(e.target.value))}>
          <option value="720">720p</option>
          <option value="1080">1080p</option>
        </select>
      </label>
      <label>
        帧率{' '}
        <select value={fps} onChange={(e) => rate(Number(e.target.value))}>
          <option>24</option>
          <option>30</option>
        </select>
      </label>
      <label>
        输出画幅{' '}
        <select value={ratio} onChange={(e) => choose(e.target.value)}>
          <option value="camera">跟随机位</option>
          <option>16:9</option>
          <option>9:16</option>
          <option value="custom">自定义</option>
        </select>
      </label>
      {ratio === 'custom' && (
        <>
          <label>
            宽比
            <input type="number" min={1} value={x} onChange={(e) => setX(e.target.value)} />
          </label>
          <label>
            高比
            <input type="number" min={1} value={y} onChange={(e) => setY(e.target.value)} />
          </label>
        </>
      )}
    </div>
  )
}

function movieSummary(
  camera: string,
  { width, height, fps }: NonNullable<ReturnType<typeof movieSize>>,
  frames: number,
) {
  return (
    camera +
    ' · ' +
    width +
    ' × ' +
    height +
    ' · ' +
    fps +
    ' FPS · ' +
    (Math.ceil((frames * fps) / 30) / fps).toFixed(2) +
    ' 秒'
  )
}
