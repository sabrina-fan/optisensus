'use client'
import { useEffect, useRef, useState } from 'react'
import { BoardAssistant } from './BoardAssistant.tsx'
import { screenToWorld, zoomViewportAt } from '../../ic-002/canvas-lab/viewport.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import { useBoard, type Board } from './use-board.ts'
import { useGestures } from './use-board-gestures.ts'
import { frame, type Point } from './board-model.ts'
import { Nodes, Edges } from './BoardNodes.tsx'
import { Creator, CreativeLinks, attach } from './BoardTools.tsx'
import { BoardInspector } from './BoardInspector.tsx'
import { BoardMap } from './BoardMap.tsx'
import styles from './Board.module.css'

type Props = { canvas: CanvasProject; state: CanvasWorkspaceController }
type Gestures = ReturnType<typeof useGestures>
function Zoom({ b }: { b: Board }) {
  const fit = useFit(b)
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
    </div>
  )
}

function Rail({ b, g }: { b: Board; g: Gestures }) {
  const [map, show] = useState(false)
  return (
    <>
      <div className={styles.rail}>
        <button
          className={styles.primary}
          aria-label="新建节点"
          title="新建节点"
          disabled={b.locked}
          onClick={() => g.setMenu(g.menu ? null : { x: 62, y: 80 })}
        >
          ＋
        </button>
        <button aria-pressed={g.pan} onClick={() => g.setPan(!g.pan)} title="拖动画布">
          平移
        </button>
        <button disabled={b.locked || !b.current.selection.length} onClick={b.group}>
          分组
        </button>
        <button disabled={b.locked || !b.current.selection.length} onClick={b.remove}>
          删除
        </button>
        <button disabled={b.locked || !b.canUndo} onClick={() => b.travel()}>
          撤销
        </button>
        <button disabled={b.locked || !b.canRedo} onClick={() => b.travel(true)}>
          重做
        </button>
        <button aria-pressed={map} onClick={() => show(!map)}>
          地图
        </button>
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
              const copy = {
                ...node,
                id: crypto.randomUUID(),
                position: { x: node.position.x + 40, y: node.position.y + 40 },
                title: node.title.slice(0, 1995) + ' · 副本',
              }
              b.commit({ ...b.current, nodes: [...b.current.nodes, copy], selection: [copy.id] })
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
  const { x, y, k } = b.view
  const spacing = Math.max(8, 24 * k) + 'px'
  return (
    <div
      className={styles.surface}
      data-testid="board"
      data-view={JSON.stringify(b.view)}
      data-bg={b.background}
      data-pan={g.pan}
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
      {!g.menu && (
        <div className={styles.legend}>
          <Creator b={b} close={g.cancel} />
        </div>
      )}
      <Rail b={b} g={g} />
      <Zoom b={b} />
      <Menu b={b} g={g} edit={edit} />
    </div>
  )
}

function Bar({ b, state, canvas }: { b: Board } & Props) {
  const { links, assistant, tools, trigger, show, open, dismiss } = usePanels()
  return (
    <>
      <div className={styles.bar}>
        <button
          disabled={state.canWrite && b.dirty}
          title={state.canWrite && b.dirty ? '请先保存画布' : undefined}
          onClick={() => document.getElementById('canvas-library')?.scrollIntoView()}
        >
          画布库
        </button>
        <strong>{canvas.name}</strong>
        <button
          ref={tools}
          aria-expanded={links}
          onClick={() => {
            show(!links)
            open(false)
          }}
        >
          创作工具
        </button>
        <button
          ref={trigger}
          aria-expanded={assistant}
          data-testid="canvas-assistant-link"
          onClick={() => {
            open(!assistant)
            show(false)
          }}
        >
          画布助手
        </button>
        <button
          disabled={state.canWrite && b.dirty}
          title={state.canWrite && b.dirty ? '请先保存画布' : undefined}
          onClick={() => document.getElementById('canvas-project-tools')?.scrollIntoView()}
        >
          节点工具
        </button>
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
    <section className={styles.board} onKeyDown={shortcut}>
      <Bar b={b} state={state} canvas={canvas} />
      <Surface b={b} edit={edit} />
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

// Keep an explicit fit active across reflows until a manual pan or zoom changes the view.
function useFit({ current, surface, setView }: Board) {
  const fitView = useRef<Board['view'] | null>(null)
  const { nodes } = current
  const latest = useRef(nodes)
  useEffect(() => {
    latest.current = nodes
  }, [nodes])
  function fit() {
    const el = surface.current
    if (!el) return
    const next = frame(nodes, { x: el.clientWidth, y: el.clientHeight })
    fitView.current = next
    setView(next)
  }
  useEffect(() => {
    const el = surface.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      const prior = fitView.current
      if (!prior) return
      const next = frame(latest.current, { x: el.clientWidth, y: el.clientHeight })
      fitView.current = next
      setView((view) => (view === prior ? next : view))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [setView, surface])
  return fit
}
