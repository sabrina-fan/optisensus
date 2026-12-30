import { AssetPickerNode } from './AssetPickerNode.tsx'
import { useArchiveSource, VisibleMedia, Stream } from './BoardArchiveMedia.tsx'
import { memo, useEffect, useState, useRef } from 'react'
import { parseCameraControl } from '../../../lib/camera/camera-control.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { kinds, type Kind } from './board-model.ts'
import styles from './Board.module.css'
import studio from './CanvasStudio.module.css'

export function mediaSource(node: CanvasNode) {
  // A stored image must be previewed under the current canvas grant, even in older drafts with stale inline pixels.
  if ((node.type === 'image' || node.type === 'panorama') && node.metadata.storageKey) return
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

function Picture({
  node,
  src,
  fail,
  showInfo,
}: {
  showInfo: boolean
  node: CanvasNode
  src: string
  fail: () => void
}) {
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
        {showInfo && (
          <span>
            {size}
            {typeof node.metadata.bytes === 'number' && ' · ' + node.metadata.bytes.toLocaleString() + ' B'}
          </span>
        )}
        {camera.ok && camera.value.enabled && (
          <span>
            {camera.value.focalLength} mm · f/{camera.value.aperture}
          </span>
        )}
      </div>
    </>
  )
}

function Player({ node, src, showInfo = true }: { showInfo?: boolean; node: CanvasNode; src: string }) {
  const [failed, set] = useState(false)
  const fail = () => set(true)
  const archived = src.startsWith('/')
  if (failed)
    return (
      <div className={styles.failure} role="alert">
        {archived ? '预览失败，请检查访问权限、画布版本或文件格式' : '无法解码素材，请检查文件格式'}
        <button onClick={() => set(false)}>重试预览</button>
      </div>
    )
  if (archived && (node.type === 'video' || node.type === 'audio'))
    return <Stream node={node} src={src} fail={fail} />
  if (archived || src.startsWith('data:image/'))
    return <Picture showInfo={showInfo} node={node} src={src} fail={fail} />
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

export const Preview = memo(function Preview({
  node,
  expanded = false,
  showInfo = true,
}: {
  node: CanvasNode
  expanded?: boolean
  showInfo?: boolean
}) {
  const archive = useArchiveSource(node)
  const src = mediaSource(node)
  if (src) return <Player showInfo={showInfo} key={src} node={node} src={src} />
  if (archive && expanded)
    return (
      <div className={styles.archive}>
        <Player key={archive} node={node} src={archive} />
      </div>
    )
  if (archive)
    return (
      <VisibleMedia key={archive}>
        <Player showInfo={showInfo} node={node} src={archive} />
      </VisibleMedia>
    )
  if (node.metadata.projectAsset) return <AssetPickerNode node={node} />
  return <Placeholder node={node} />
})

function Placeholder({ node }: { node: CanvasNode }) {
  const { content, prompt, storageKey } = node.metadata
  if (node.metadata.assetState === 'needs_reselect') return <p>素材权限或版本已失效，请重新选择</p>
  const text = content || prompt
  if (storageKey && ['image', 'panorama', 'video', 'audio'].includes(node.type))
    return <p>媒体未保存或格式不支持预览</p>
  if (typeof text === 'string' && text) return <p>{text}</p>
  return (
    <div className={studio.placeholder}>
      {node.type === 'director' && (
        <svg
          viewBox="0 0 100 90"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 59 50 40l44 19-44 21z" fill="currentColor" fillOpacity=".05" />
          <path opacity=".45" d="m17 54 44 21M28 49l44 21M39 45l44 20M17 65l44-20M28 70l44-21M39 75l44-21" />
          <path d="M32 30 51 22l18 8v21l-18 9-19-9Z" fill="var(--os-color-surface)" />
          <path d="m32 30 19 9v21l-19-9ZM51 39l18-9v21l-18 9Z" fill="currentColor" fillOpacity=".12" />
          <path d="M12 29V15h14m48 0h14v14" />
        </svg>
      )}
      <span>双击编辑{kinds[node.type as Kind] ?? node.type}</span>
    </div>
  )
}

export function ExpandMedia({ nodes, selection }: { nodes: CanvasNode[]; selection: string[] }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [open, set] = useState(false)
  const origin = useRef<HTMLMediaElement | null>(null)
  const node = selection.length === 1 ? nodes.find((n) => n.id === selection[0]) : undefined
  const archive = useArchiveSource(node)
  if (!node || !(mediaSource(node) || archive)) return null
  return (
    <>
      <button
        onClick={() => {
          const board = ref.current?.closest('[data-view]')
          const players =
            board?.querySelectorAll<HTMLMediaElement>('[data-node] video,[data-node] audio') ?? []
          origin.current = null
          for (const player of players) {
            player.pause()
            if (archive && player.getAttribute('src') === archive) origin.current = player
          }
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
        onLoadedMetadataCapture={(event) => {
          if (event.target instanceof HTMLMediaElement && origin.current)
            event.target.currentTime = origin.current.currentTime
        }}
        onClose={(event) => {
          // A queued close can arrive after the next node has already opened.
          if (event.currentTarget.open) return
          const media = event.currentTarget.querySelector<HTMLMediaElement>('audio,video')
          if (media?.readyState && origin.current) origin.current.currentTime = media.currentTime
          origin.current = null
          set(false)
        }}
        onKeyDown={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <header>
          <strong>{node.title}</strong>
          <button onClick={() => ref.current?.close()}>关闭预览</button>
        </header>
        {open && <Preview node={node} expanded />}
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
