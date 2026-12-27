'use client'
import { useEffect, useState } from 'react'
import { ThemeToggle } from '@optisensus/ui'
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
  const size = b.size()
  const zoom = (factor: number) =>
    b.setView((v) => zoomViewportAt(v, { x: size.x / 2, y: size.y / 2 }, v.k * factor))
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
      <button onClick={() => b.setView(frame(b.current.nodes, size))}>适应</button>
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
function Menu({ b, g }: { b: Board; g: Gestures }) {
  if (!g.menu) return null
  const point = screenToWorld(b.view, g.menu)
  return (
    <div
      data-panel
      className={styles.menu}
      style={{
        left: Math.max(6, Math.min(b.size().x - 190, g.menu.x)),
        top: Math.max(5, Math.min(g.menu.y, b.size().y - 365)),
      }}
    >
      <Creator b={b} point={point} close={g.cancel} />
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
      onContextMenu={(e) => {
        e.preventDefault()
        const n = e.target instanceof Element && e.target.closest<HTMLElement>('[data-node]')
        if (n && n.dataset.node) edit(n.dataset.node)
        else g.setMenu(point(e))
      }}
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
      <Menu b={b} g={g} />
    </div>
  )
}

function Bar({ b, state, canvas }: { b: Board } & Props) {
  const [links, show] = useState(false)
  const workspace = state.collection.workspaceId
  return (
    <>
      <div className={styles.bar}>
        <button onClick={() => document.getElementById('canvas-library')?.scrollIntoView()}>画布库</button>
        <strong>{canvas.name}</strong>
        <button aria-expanded={links} onClick={() => show(!links)}>
          创作工具
        </button>
        <a
          href={'/ic-010/assistant-lab?workspaceId=' + encodeURIComponent(workspace)}
          onClick={() => sessionStorage.setItem('ica-canvas:' + workspace, canvas.id)}
        >
          画布助手
        </a>
        <button onClick={() => document.getElementById('canvas-project-tools')?.scrollIntoView()}>
          节点工具
        </button>
        <select
          aria-label="画布背景"
          data-testid="board-background"
          disabled={b.locked}
          value={b.background}
          onChange={(e) =>
            b.setBackground(
              e.target.value === 'blank' ? 'blank' : e.target.value === 'dots' ? 'dots' : 'lines',
            )
          }
        >
          <option value="dots">点阵</option>
          <option value="lines">网格</option>
          <option value="blank">纯色</option>
        </select>
        <ThemeToggle />
        <button
          className={styles.primary}
          disabled={b.locked || !b.dirty}
          onClick={() => void state.editor.saveBoard(b.snapshot)}
        >
          保存画布
        </button>
      </div>
      {links && <CreativeLinks state={state} />}
    </>
  )
}

export function CanvasBoard({ canvas, state, changed }: Props & { changed: (v: boolean) => void }) {
  const b = useBoard(canvas.document, !state.canWrite || state.busy !== null)
  const [id, edit] = useState('')
  const node = b.current.nodes.find((n) => n.id === id)
  const { dirty } = b
  useEffect(() => {
    changed(dirty)
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, changed])
  const status = state.collection.actionState
  return (
    <section className={styles.board}>
      <Bar b={b} state={state} canvas={canvas} />
      <Surface b={b} edit={edit} />
      <footer role="status">
        {state.canWrite ? (dirty ? '有未保存的修改' : '已保存') : '只读'} · v{canvas.version}　
        {status.state === 'error'
          ? status.message
          : b.message || '拖动节点 · 空白处框选 · 滚轮缩放 · Esc 取消'}
      </footer>
      {node && <BoardInspector node={node} b={b} close={() => edit('')} />}
    </section>
  )
}
