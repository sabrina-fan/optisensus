import { openCanvas } from '../../../lib/canvas-archive-client.ts'
import { ImageScope } from './BoardPng.tsx'
import { copySavedPrompt } from '../../../lib/ic/canvas/node-prompt-snapshot.ts'
import { NodeMediaReplace } from './NodeMediaReplace.tsx'
import { useContext, useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Board } from './use-board.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { useArchiveSource } from './BoardArchiveMedia.tsx'
import { mediaSource } from './BoardMedia.tsx'
import { imageLabels, type ImageTool } from './board-image.ts'
import type { Choose } from './BoardImageTools.tsx'
import styles from './Board.module.css'
import s from './BoardQuick.module.css'

type Target = { b: Board; node: CanvasNode }
const prefKey = 'ic.image.toolbar.v1'
type Settings = { labels: boolean; tools: ImageTool[] }
function preferences(): Settings {
  const defaults = { labels: false, tools: imageLabels }
  try {
    const value: unknown = JSON.parse(localStorage.getItem(prefKey) ?? 'null')
    if (value && typeof value === 'object' && 'tools' in value && Array.isArray(value.tools)) {
      const tools = new Set<unknown>(value.tools)
      return {
        labels: 'labels' in value && value.labels === true,
        tools: imageLabels.filter((label) => tools.has(label)),
      }
    }
  } catch {
    return defaults
  }
  return defaults
}
function SettingsDialog({
  settings,
  done,
  close,
}: {
  settings: Settings
  done: (s: Settings) => void
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      data-panel
      ref={ref}
      aria-label="自定义工具栏"
      className={styles.dialog}
      onCancel={close}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          done({ labels: data.has('labels'), tools: imageLabels.filter((label) => data.has(label)) })
        }}
      >
        <header>
          <strong>自定义工具栏</strong>
          <button type="button" onClick={close}>
            取消
          </button>
        </header>
        <fieldset>
          <label>
            显示按钮文字
            <input type="checkbox" name="labels" defaultChecked={settings.labels} />
          </label>
          {imageLabels.map((label) => (
            <label key={label}>
              {label}
              <input type="checkbox" name={label} defaultChecked={settings.tools.includes(label)} />
            </label>
          ))}
          <button className={styles.primary}>完成</button>
        </fieldset>
      </form>
    </dialog>
  )
}

function imageRatio(b: Board, node: CanvasNode) {
  const img = b.surface.current?.querySelector<HTMLImageElement>(
    '[data-node="' + CSS.escape(node.id) + '"] img',
  )
  if (img?.naturalWidth && img.naturalHeight) return img.naturalWidth / img.naturalHeight
  return node.width / node.height
}
function toggle({ node, b }: Target) {
  const freeResize = !node.metadata.freeResize
  const height = freeResize ? node.height : node.width / imageRatio(b, node)
  const position = { x: node.position.x, y: node.position.y + (node.height - height) / 2 }
  b.patch({ ...node, position, height, metadata: { ...node.metadata, freeResize } })
}

const glyphs: Record<ImageTool, string> = { 反推提示词: '✧', 裁剪: '⌗', 切图: '⊞', 本地放大: '↗' }
function CopyPrompt({ node, b }: Target) {
  const scope = useContext(ImageScope)
  async function copy() {
    const workspace = scope?.state.activeWorkspace
    if (!scope || !workspace) return b.report('没有读取这张图片的权限')
    b.report(await copySavedPrompt(workspace.id, scope.canvas.id, node, openCanvas))
  }
  if (node.type !== 'image') return null
  return (
    <button type="button" title="复制生成这张图片的提示词" onClick={() => void copy()}>
      复制原提示词
    </button>
  )
}
export function QuickBar({ node, b, choose }: Target & { choose: Choose }) {
  const [settings, set] = useState(preferences)
  const [show, open] = useState(false)
  const archive = useArchiveSource(node)
  const src = mediaSource(node) ?? archive
  if (b.locked) return null
  if (node.type === 'audio' || node.type === 'video' || !src)
    return (
      <div data-panel role="group" aria-label="媒体快捷工具" className={s.bar}>
        <CopyPrompt b={b} node={node} />
        <NodeMediaReplace key={node.id} node={node} b={b} />
      </div>
    )
  const label = node.metadata.freeResize ? '锁定比例' : '自由缩放'
  function save(next: Settings) {
    set(next)
    try {
      localStorage.setItem(prefKey, JSON.stringify(next))
    } catch {
      b.report('浏览器未允许保存偏好，本次仍可使用')
    }
    open(false)
  }
  return (
    <>
      <div data-panel role="group" aria-label="图片快捷工具" className={s.bar}>
        <CopyPrompt b={b} node={node} />
        <NodeMediaReplace key={node.id} node={node} b={b} />
        {settings.tools.map((tool) => (
          <button key={tool} aria-label={tool} title={tool} onClick={() => choose({ node, tool, src })}>
            <span aria-hidden>{glyphs[tool]}</span>
            {settings.labels && tool}
          </button>
        ))}
        <button title={label} aria-label={label} onClick={() => toggle({ node, b })}>
          {node.metadata.freeResize ? '↔' : '◇'}
          {settings.labels && label}
        </button>
        <button title="自定义工具栏" aria-label="自定义工具栏" onClick={() => open(true)}>
          ⚙
        </button>
      </div>
      {show && <SettingsDialog settings={settings} done={save} close={() => open(false)} />}
    </>
  )
}

function size({ node, b }: Target, dx: number, dy: number) {
  const free = node.metadata.freeResize
  const ratio = imageRatio(b, node)
  const scale = Math.abs(dx) >= Math.abs(dy) ? dx : dy * ratio
  const width = Math.max(100, Math.min(4096, node.width + (free ? dx : scale)))
  return { width, height: free ? Math.max(80, Math.min(4096, node.height + dy)) : width / ratio }
}

export function Resize({ node, b }: Target) {
  const start = useRef<{ x: number; y: number; el: HTMLElement } | null>(null)
  function drag(e: PointerEvent<HTMLButtonElement>, finish = false) {
    const origin = start.current
    if (!origin) return
    const dx = (e.clientX - origin.x) / b.view.k
    const dy = (e.clientY - origin.y) / b.view.k
    const next = size({ node, b }, dx, dy)
    if (!finish) {
      origin.el.style.width = next.width + 'px'
      origin.el.style.height = next.height + 'px'
      return
    }
    restore()
    if (!b.locked && (dx || dy)) b.patch({ ...node, ...next })
  }
  function restore() {
    if (!start.current) return
    start.current.el.style.width = node.width + 'px'
    start.current.el.style.height = node.height + 'px'
    start.current = null
  }
  return (
    <button
      aria-label="调整节点大小"
      title="拖动或按方向键调整大小"
      className={s.handle}
      disabled={b.locked}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, y: e.clientY, el: e.currentTarget.closest('article')! }
      }}
      onPointerMove={(e) => drag(e)}
      onPointerUp={(e) => drag(e, true)}
      onLostPointerCapture={restore}
      onKeyDown={(e) => {
        if (e.key === 'Escape') restore()
        const step: Record<string, [number, number]> = {
          ArrowLeft: [-8, 0],
          ArrowRight: [8, 0],
          ArrowUp: [0, -8],
          ArrowDown: [0, 8],
        }
        const delta = step[e.key]
        if (!delta) return
        e.preventDefault()
        b.patch({ ...node, ...size({ node, b }, ...delta) })
      }}
    >
      ◢
    </button>
  )
}

export function textSize(node: CanvasNode) {
  const value = node.metadata.fontSize
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(10, Math.min(32, value)) : 14
}
export function FontTools({ node, b }: Target) {
  const value = textSize(node)
  const change = (step: number) =>
    b.patch({ ...node, metadata: { ...node.metadata, fontSize: Math.max(10, Math.min(32, value + step)) } })
  return (
    <>
      <button
        aria-label="减小字号"
        title="减小字号"
        disabled={b.locked || value <= 10}
        onClick={() => change(-2)}
      >
        A−
      </button>
      <span className={s.font}>{value}</span>
      <button
        aria-label="增大字号"
        title="增大字号"
        disabled={b.locked || value >= 32}
        onClick={() => change(2)}
      >
        A+
      </button>
    </>
  )
}
