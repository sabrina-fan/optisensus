import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CanvasNode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import styles from './Board.module.css'

type ArchiveSource = { storageKey: string; url: string; canDerive: boolean }
const Archive = createContext<ReadonlyMap<string, ArchiveSource>>(new Map())
const formats =
  /^(?:image\/(?:png|jpeg|gif|webp|avif)|video\/(?:mp4|webm|ogg|quicktime)|audio\/(?:wav|x-wav|mpeg|mp4|webm|ogg|aac|flac))$/iu

// 与同源 canvas-archive-preview 的媒体响应上限保持一致。
const maxPreviewBytes = 512 * 1024 * 1024
function canDerive(id: string, mime: string, bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxPreviewBytes) return false
  return (
    /^[A-Za-z0-9._:-]{1,128}$/u.test(id) &&
    /^(?:video\/(?:mp4|webm)|audio\/(?:mpeg|wav|mp4|aac|ogg|flac|webm))$/iu.test(mime)
  )
}

function matchesFormat(node: CanvasNode, mime: string) {
  const kind = node.type === 'panorama' ? 'image' : node.type
  return formats.test(mime) && mime.toLowerCase().startsWith(kind + '/')
}

function previewBase(workspace: string, canvas: CanvasProject) {
  if (!workspace || !canvas.id || !Number.isSafeInteger(canvas.version) || canvas.version < 1) return
  return (
    '/api/ic/canvas/' +
    encodeURIComponent(workspace) +
    '/canvases/' +
    encodeURIComponent(canvas.id) +
    '/media/preview?version=' +
    canvas.version +
    '&nodeId='
  )
}
export function ArchiveScope({
  workspace,
  canvas,
  children,
}: {
  workspace: string
  canvas: CanvasProject | null
  children: ReactNode
}) {
  const sources = useMemo(() => {
    const map = new Map<string, ArchiveSource>()
    if (!canvas) return map
    const base = previewBase(workspace, canvas)
    if (!base) return map
    const files = new Map(canvas.document.media.map((m) => [m.storageKey, m]))
    for (const node of canvas.document.nodes) {
      const key = node.metadata.storageKey
      if (typeof key !== 'string' || !key) continue
      const file = files.get(key)
      if (!file || !matchesFormat(node, file.mimeType)) continue
      map.set(node.id, {
        canDerive: canDerive(node.id, file.mimeType, file.bytes),
        storageKey: key,
        url: base + encodeURIComponent(node.id),
      })
    }
    return map
  }, [workspace, canvas])
  return <Archive.Provider value={sources}>{children}</Archive.Provider>
}

export function useArchiveSources() {
  return useContext(Archive)
}

export function useArchiveSource(node?: CanvasNode) {
  const sources = useArchiveSources()
  if (!node) return
  const entry = sources.get(node.id)
  return entry && entry.storageKey === node.metadata.storageKey ? entry.url : undefined
}

export function VisibleMedia({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, set] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        set(true)
        observer.disconnect()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <div className={styles.archive} ref={ref}>
      {visible ? children : null}
    </div>
  )
}

function time(seconds: number) {
  if (!Number.isFinite(seconds)) return '--:--'
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export function Stream({ node, src, fail }: { node: CanvasNode; src: string; fail: () => void }) {
  const [progress, set] = useState('')
  const Media = node.type === 'video' ? 'video' : 'audio'
  const update = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const el = e.currentTarget
    set(time(el.currentTime) + ' / ' + time(el.duration))
  }
  return (
    <>
      <Media
        src={src}
        aria-label={node.title}
        preload="metadata"
        controls
        playsInline
        onError={fail}
        onDurationChange={update}
        onTimeUpdate={update}
        onDoubleClick={(e) => e.stopPropagation()}
      />
      <div className={styles.caption}>{progress || '正在读取媒体…'}</div>
    </>
  )
}
