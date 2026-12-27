'use client'
import { useEffect, useRef, useState } from 'react'
import { ConnectionMenu } from './ConnectionMenu.tsx'
import { BoardIcon } from './BoardIcon.tsx'
import { BoardAssistant } from './BoardAssistant.tsx'
import { screenToWorld, zoomViewportAt } from '../../ic-002/canvas-lab/viewport.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import { useBoard, useFit, type Board } from './use-board.ts'
import { useGestures } from './use-board-gestures.ts'
import { type Point } from './board-model.ts'
import { Nodes, Edges } from './BoardNodes.tsx'
import { BoardDeriveAction } from './BoardDerive.tsx'
import { ExpandMedia } from './BoardMedia.tsx'
import { Creator, CreativeLinks, attach, Legend } from './BoardTools.tsx'
import { BoardInspector } from './BoardInspector.tsx'
import { BoardMap } from './BoardMap.tsx'
import styles from './Board.module.css'

type Props = { canvas: CanvasProject; state: CanvasWorkspaceController }
type Gestures = ReturnType<typeof useGestures>
function Zoom({ b, fit }: { b: Board; fit: () => void }) {
  const zoom = (factor: number) => {
    const size = b.size()
    b.setView((v) => zoomViewportAt(v, { x: size.x / 2, y: size.y / 2 }, v.k * factor))
  }
  return (
    <div className={styles.zoom}>
      <span>
        已选 {b.current.selection.length} / {b.current.nodes.length}
      </span>
      <button type="button" aria-label="缩小画布" onClick={() => zoom(0.8)}>
        −
      </button>
      <button onClick={() => zoom(1 / b.view.k)}>{Math.round(b.view.k * 100)}%</button>
      <button type="button" aria-label="放大画布" onClick={() => zoom(1.25)}>
        +
      </button>
      <button onClick={fit}>适应</button>
      <BoardDeriveAction
        node={
          b.current.selection.length === 1
            ? b.current.nodes.find((n) => n.id === b.current.selection[0])
            : undefined
        }
        dirty={b.dirty}
      />
      <ExpandMedia nodes={b.current.nodes} selection={b.current.selection} />
    </div>
  )
}

function Tool({
  name,
  label = name,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  name: React.ComponentProps<typeof BoardIcon>['name']
  label?: string
}) {
  return (
    <button title={label} aria-label={label} {...rest}>
      <BoardIcon name={name} />
    </button>
  )
}
function Rail({ b, g, fit }: { b: Board; g: Gestures; fit: () => void }) {
  const [map, show] = useState(false)
  return (
    <>
      <div className={styles.rail}>
        <button
          className={styles.primary}
          aria-label="新建节点"
          title="新建节点"
          disabled={b.locked}
          onClick={() => g.setMenu(g.menu ? null : { x: 68, y: Math.max(10, b.size().y / 2 - 170) })}
        >
          ＋
        </button>
        <Tool name="平移" aria-pressed={g.pan} onClick={g.togglePan} />
        <Tool name="连线" disabled={b.locked} aria-pressed={g.wiring} onClick={g.wire} />
        <Tool name="分组" disabled={b.locked || !b.current.selection.length} onClick={b.group} />
        <Tool name="删除" disabled={b.locked || !b.current.selection.length} onClick={b.remove} />
        <Tool name="撤销" disabled={b.locked || !b.canUndo} onClick={() => b.travel()} />
        <Tool name="重做" disabled={b.locked || !b.canRedo} onClick={() => b.travel(true)} />
        <Tool name="地图" aria-pressed={map} onClick={() => show(!map)} />
        <Tool name="适应" label="适应画布" onClick={fit} />
      </div>
      {map && <BoardMap b={b} />}
    </>
  )
}
function Menu({ b, g, edit }: { b: Board; g: Gestures; edit: (id: string) => void }) {
  if (!g.menu) return null
  const point = screenToWorld(b.view, g.menu)
  const node = b.current.nodes.find((n) => n.id === g.menu?.node)
  return (
    <div
      data-panel
      className={styles.menu}
      style={{
        left: Math.max(6, Math.min(b.size().x - 190, g.menu.x)),
        top: Math.max(5, Math.min(g.menu.y, b.size().y - 365)),
      }}
    >
      {node ? (
        <div className={styles.palette} role="group" aria-label="节点操作">
          <button
            onClick={() => {
              g.cancel()
              edit(node.id)
            }}
          >
            节点属性
          </button>
          <button
            disabled={b.locked}
            onClick={() => {
              g.cancel()
              b.duplicate(node)
            }}
          >
            复制节点
          </button>
          <button
            disabled={b.locked}
            onClick={() => {
              g.cancel()
              b.remove()
            }}
          >
            {node.type === 'group' ? '解散分组' : '删除节点'}
          </button>
        </div>
      ) : (
        <Creator b={b} point={point} close={g.cancel} />
      )}
      <button onClick={g.cancel}>取消</button>
    </div>
  )
}
function GraphLayer({ b, g, edit }: { b: Board; g: Gestures; edit: (id: string) => void }) {
  const nodes = g.preview?.nodes ?? b.current.nodes
  const { x, y, k } = b.view
  const { vertical, horizontal } = g.preview?.guides ?? {}
  return (
    <>
      <div
        className={styles.world}
        style={{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')' }}
      >
        <Edges b={b} nodes={nodes} />
        <Nodes b={b} nodes={nodes} edit={edit} />
      </div>
      {vertical !== undefined && <i className={styles.guideX} style={{ left: x + vertical * k }} />}
      {horizontal !== undefined && <i className={styles.guideY} style={{ top: y + horizontal * k }} />}
      {g.box && <div className={styles.box} style={g.box} />}
    </>
  )
}
function point(e: { currentTarget: HTMLElement; clientX: number; clientY: number }): Point {
  const r = e.currentTarget.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}
function Surface({ b, edit }: { b: Board; edit: (id: string) => void }) {
  const g = useGestures(b)
  const fit = useFit(b)
  const { x, y, k } = b.view
  const spacing = Math.max(14, 24 * k) + 'px'
  return (
    <div
      className={styles.surface}
      data-testid="board"
      data-view={JSON.stringify(b.view)}
      data-bg={b.background}
      data-pan={g.pan}
      data-wiring={g.wiring}
      tabIndex={0}
      aria-label="无限画布编辑区"
      ref={b.surface}
      style={{ backgroundPosition: x + 'px ' + y + 'px', backgroundSize: spacing + ' ' + spacing }}
      onPointerDown={g.down}
      onPointerMove={g.move}
      onPointerUp={g.up}
      onPointerCancel={g.cancel}
      onKeyDown={g.key}
      onKeyUp={g.release}
      onBlur={g.release}
      onContextMenu={contextMenu(b, g)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        attach(b, e.dataTransfer.files[0], screenToWorld(b.view, point(e)))
      }}
      onPaste={(e) => {
        if (b.locked) return
        const text = e.clipboardData.getData('text/plain')
        if (text) b.add('text', undefined, { content: text })
        else attach(b, e.clipboardData.files[0])
      }}
    >
      <GraphLayer b={b} g={g} edit={edit} />
      {!b.current.nodes.length && (
        <div className={styles.empty}>
          <strong>从一个节点开始</strong>
          <p>从上方添加节点，或拖入图片、音频和视频</p>
        </div>
      )}
      {!g.menu && <Legend b={b} close={g.cancel} />}
      {g.wiring && (
        <div className={styles.hint} role="status">
          {b.link ? '选择目标节点 · Esc 取消' : '选择来源节点 · Esc 取消'}
        </div>
      )}
      <Rail b={b} g={g} fit={fit} />
      <Zoom b={b} fit={fit} />
      <Menu b={b} g={g} edit={edit} />
    </div>
  )
}

function Jump({ name, dirty }: { name: '画布库' | '节点工具'; dirty: boolean }) {
  const id = name === '画布库' ? 'canvas-library' : 'canvas-project-tools'
  return (
    <button
      aria-label={name}
      disabled={dirty}
      title={dirty ? name + ' · 请先保存画布' : name}
      onClick={() => document.getElementById(id)?.scrollIntoView()}
    >
      <BoardIcon name={name} />
      {name}
    </button>
  )
}
function Bar({ b, state, canvas }: { b: Board } & Props) {
  const { links, assistant, tools, trigger, show, open, dismiss } = usePanels()
  return (
    <>
      <div className={styles.bar}>
        <Jump name="画布库" dirty={state.canWrite && b.dirty} />
        <strong>{canvas.name}</strong>
        <span className={styles.count}>
          {b.current.nodes.length} 节点　·　{b.current.edges.length} 连线
        </span>
        <button
          aria-label="创作工具"
          title="创作工具"
          ref={tools}
          aria-expanded={links}
          onClick={() => {
            show(!links)
            open(false)
          }}
        >
          <BoardIcon name="创作工具" />
          创作工具
        </button>
        <button
          aria-label="画布助手"
          title="画布助手"
          ref={trigger}
          aria-expanded={assistant}
          data-testid="canvas-assistant-link"
          onClick={() => {
            open(!assistant)
            show(false)
          }}
        >
          <BoardIcon name="画布助手" />
          画布助手
        </button>
        <Jump name="节点工具" dirty={state.canWrite && b.dirty} />
        <Background b={b} />
        <button
          className={styles.primary}
          disabled={b.locked || !b.dirty}
          onClick={() => void state.editor.saveBoard(b.snapshot)}
        >
          保存画布
        </button>
      </div>
      {links && <CreativeLinks state={state} />}
      {assistant && <BoardAssistant state={state} canvas={canvas} dirty={b.dirty} close={dismiss} />}
    </>
  )
}

export function CanvasBoard({ canvas, state, changed }: Props & { changed: (v: boolean) => void }) {
  const board = useBoardSpace()
  const b = useBoard(canvas.document, !state.canWrite || state.busy !== null)
  const [id, edit] = useState('')
  const node = b.current.nodes.find((n) => n.id === id)
  const dirty = state.canWrite && b.dirty
  useEffect(() => {
    changed(dirty)
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, changed])
  function shortcut(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (dirty && !b.locked && !node) void state.editor.saveBoard(b.snapshot)
    }
  }
  const status = state.collection.actionState
  return (
    <section ref={board} className={styles.board} onKeyDown={shortcut}>
      <Bar b={b} state={state} canvas={canvas} />
      <Surface b={b} edit={edit} />
      {b.pending && !b.locked && <ConnectionMenu b={b} anchor={b.pending.anchor} />}
      <footer role="status" data-testid="board-status">
        {state.canWrite ? (dirty ? '有未保存的修改' : '已保存') : '只读'} · v{canvas.version}　
        {status.state === 'error'
          ? status.message
          : b.message || '拖动节点 · 空白处框选 · 滚轮缩放 · Esc 取消'}
      </footer>
      {node && <BoardInspector node={node} b={b} close={() => edit('')} />}
    </section>
  )
}

function usePanels() {
  const [links, show] = useState(false)
  const [assistant, open] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const tools = useRef<HTMLButtonElement>(null)
  function dismiss() {
    if (assistant) trigger.current?.focus()
    if (links) tools.current?.focus()
    open(false)
    show(false)
  }
  useEffect(() => {
    if (!assistant && !links) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  })

  return { links, assistant, tools, trigger, show, open, dismiss }
}

function Background({ b }: { b: Board }) {
  return (
    <select
      aria-label="画布背景"
      data-testid="board-background"
      disabled={b.locked}
      value={b.background}
      onChange={(e) =>
        b.setBackground(e.target.value === 'blank' ? 'blank' : e.target.value === 'dots' ? 'dots' : 'lines')
      }
    >
      <option value="dots">点阵</option>
      <option value="lines">网格</option>
      <option value="blank">纯色</option>
    </select>
  )
}

function contextMenu(b: Board, g: Gestures) {
  return (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    g.cancel()
    const node = e.target instanceof Element && e.target.closest<HTMLElement>('[data-node]')?.dataset.node
    if (node) b.select([node])
    g.setMenu(node ? { ...point(e), node } : point(e))
  }
}

// The shared header can wrap independently of the canvas toolbar.
function useBoardSpace() {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const board = ref.current
    if (!board) return
    const update = () =>
      board.style.setProperty(
        '--board-start',
        Math.max(0, board.getBoundingClientRect().top + window.scrollY) + 'px',
      )
    update()
    const observer = new ResizeObserver(update)
    observer.observe(document.body)
    const header = document.querySelector('body header')
    if (header) observer.observe(header)
    return () => observer.disconnect()
  }, [])
  return ref
}
