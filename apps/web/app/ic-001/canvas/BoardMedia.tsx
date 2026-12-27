import { memo, useEffect, useState, useRef } from 'react'
import { parseCameraControl } from '../../../lib/camera/camera-control.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { kinds, type Kind } from './board-model.ts'
import styles from './Board.module.css'

export function mediaSource(node: CanvasNode) {
  const src = node.metadata.dataUrl
  if (
    typeof src !== 'string' ||
    !/^data:(image\/(png|jpeg|webp|gif)|(audio|video)\/[\w.+-]+);base64,/u.test(src)
  )
    return
  return src
}

async function peaks(src: string, signal: AbortSignal) {
  const data = await (await fetch(src, { signal })).arrayBuffer()
  const decoded = await new OfflineAudioContext(1, 1, 12000).decodeAudioData(data)
  const samples = decoded.getChannelData(0)
  const bars = Array.from({ length: 72 }, (_, i) => {
    const end = Math.floor(((i + 1) * samples.length) / 72)
    let peak = 0
    for (let j = Math.floor((i * samples.length) / 72); j < end; j++)
      peak = Math.max(peak, Math.abs(samples[j] ?? 0))
    return peak
  })
  const max = Math.max(0.001, ...bars)
  return bars
    .map((v, i) => {
      const half = Math.max(1, (18 * v) / max)
      return 'M' + (2 + i * 5) + ' ' + (20 - half) + 'v' + half * 2
    })
    .join(' ')
}

function Wave({ src }: { src: string }) {
  const [path, set] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void peaks(src, signal).then(
      (value) => {
        if (!signal.aborted) set(value)
      },
      () => {
        if (!signal.aborted) set('error')
      },
    )
    return () => controller.abort()
  }, [src])
  if (path === 'error') return <small>无法解析波形</small>
  return path ? (
    <svg
      className={styles.wave}
      role="img"
      aria-label="音频波形"
      viewBox="0 0 360 40"
      preserveAspectRatio="none"
    >
      <path d={path} strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  ) : null
}

function Picture({ node, src, fail }: { node: CanvasNode; src: string; fail: () => void }) {
  const [size, set] = useState('')
  const camera = parseCameraControl(node.metadata.cameraControl)
  return (
    <>
      <img
        src={src}
        alt={node.title}
        draggable={false}
        onError={fail}
        onLoad={({ currentTarget: i }) => set(i.naturalWidth + ' × ' + i.naturalHeight)}
      />
      <div className={styles.caption}>
        <span>{size}</span>
        {camera.ok && camera.value.enabled && (
          <span>
            {camera.value.focalLength} mm · f/{camera.value.aperture}
          </span>
        )}
      </div>
    </>
  )
}

function Player({ node, src }: { node: CanvasNode; src: string }) {
  const [failed, set] = useState(false)
  const fail = () => set(true)
  if (failed) return <p role="alert">无法解码素材，请检查文件格式</p>
  if (src.startsWith('data:image/')) return <Picture node={node} src={src} fail={fail} />
  if (src.startsWith('data:video/')) return <Film title={node.title} src={src} fail={fail} />
  return (
    <>
      <Wave src={src} />
      <audio
        onError={fail}
        controls
        src={src}
        aria-label={node.title}
        onDoubleClick={(e) => e.stopPropagation()}
      />
    </>
  )
}

export const Preview = memo(function Preview({ node }: { node: CanvasNode }) {
  const src = mediaSource(node)
  const { content, prompt, storageKey } = node.metadata
  const text = content || prompt
  if (src) return <Player key={src} node={node} src={src} />
  if (typeof storageKey === 'string')
    return (
      <p>
        归档媒体仅提供摘要
        <br />
        {storageKey}
      </p>
    )
  if (typeof text === 'string' && text) return <p>{text}</p>
  return <p>双击编辑 · {kinds[node.type as Kind] ?? node.type}</p>
})

export function ExpandMedia({ nodes, selection }: { nodes: CanvasNode[]; selection: string[] }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [open, set] = useState(false)
  const node = selection.length === 1 ? nodes.find((n) => n.id === selection[0]) : undefined
  if (!node || !mediaSource(node)) return null
  return (
    <>
      <button
        onClick={() => {
          document
            .querySelectorAll<HTMLMediaElement>('[data-node] video,[data-node] audio')
            .forEach((el) => el.pause())
          set(true)
          ref.current?.showModal()
        }}
      >
        放大预览
      </button>
      <dialog
        ref={ref}
        data-panel
        className={styles.viewer}
        aria-label="素材预览"
        onClose={() => set(false)}
        onKeyDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <header>
          <strong>{node.title}</strong>
          <button onClick={() => ref.current?.close()}>关闭预览</button>
        </header>
        {open && <Preview node={node} />}
      </dialog>
    </>
  )
}

function Film({ title, src, fail }: { title: string; src: string; fail: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [started, set] = useState(false)
  return (
    <div className={styles.film} onDoubleClick={(e) => e.stopPropagation()}>
      <video
        ref={ref}
        src={src}
        playsInline
        preload="auto"
        controls={started}
        aria-label={title}
        onPlay={() => set(true)}
        onEnded={() => set(false)}
        onError={fail}
      />
      {!started && (
        <button
          aria-label={'播放' + title}
          onClick={() =>
            void ref.current?.play().catch((error: unknown) => {
              if (!(error instanceof DOMException && error.name === 'AbortError')) fail()
            })
          }
        >
          ▶
        </button>
      )}
    </div>
  )
}
