'use client'
import { useMemo, useEffect, useRef, useState } from 'react'
import { ImageScope } from './BoardPng.tsx'
import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { LayerBrowser, ShowLayers } from './CanvasStudio.tsx'
import { useBoardClipboard } from './board-clipboard.ts'
import { ConnectionMenu } from './ConnectionMenu.tsx'
import { ClearBoard } from './BoardActions.tsx'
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
import { CreativeLinks, attach, Legend } from './BoardTools.tsx'
import { BoardInspector } from './BoardInspector.tsx'
import { Rail, Jump } from './BoardToolbar.tsx'
import styles from './Board.module.css'
import studio from './CanvasStudio.module.css'

type Props = { cyHref: string | undefined; canvas: CanvasProject; state: CanvasWorkspaceController }
type Gestures = ReturnType<typeof useGestures>
function Zoom({ b, fit, g }: { b: Board; fit: () => void; g: Gestures }) {
  const image =
    b.current.selection.length === 1 &&
    b.current.nodes.find((n) => n.id === b.current.selection[0] && ['image', 'panorama'].includes(n.type))
  const zoom = (factor: number) => {
    const size = b.size()
    b.setView((v) => zoomViewportAt(v, { x: size.x / 2, y: size.y / 2 }, v.k * factor))
  }
  return (
    <div className={styles.zoom} role="group" aria-label="视口控制">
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
      {image && (
        <button
          disabled={b.locked}
          onClick={() => g.setMenu({ node: image.id, x: b.size().x / 2, y: b.size().y - 390 })}
        >
          图片工具
        </button>
      )}
      <ExpandMedia nodes={b.current.nodes} selection={b.current.selection} />
    </div>
  )
}

function GraphLayer({ b, g, edit }: { b: Board; g: Gestures; edit: (id: string) => void }) {
  const nodes = g.preview?.nodes ?? b.current.nodes
  const { x, y, k } = b.view
  const { vertical, horizontal } = g.preview?.guides ?? {}
  const guideY = useMemo(() => ({ top: y + (horizontal ?? 0) * k }), [y, horizontal, k])
  const guideX = useMemo(() => ({ left: x + (vertical ?? 0) * k }), [x, vertical, k])
  const world = useMemo(
    () => ({ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')' }),
    [x, y, k],
  )
  return (
    <>
      <div className={styles.world} style={world}>
        <Edges b={b} nodes={nodes} />
        <Nodes b={b} nodes={nodes} edit={edit} />
      </div>
      {vertical !== undefined && <i className={styles.guideX} style={guideX} />}
      {horizontal !== undefined && <i className={styles.guideY} style={guideY} />}
      {g.box && <div className={styles.box} style={g.box} />}
    </>
  )
}
function point(e: { currentTarget: HTMLElement; clientX: number; clientY: number }): Point {
  const r = e.currentTarget.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}
function useSurfaceStyle(b: Board) {
  const { x, y, k } = b.view
  const spacing = Math.max(14, 24 * k) + 'px'
  return useMemo(
    () => ({ backgroundPosition: x + 'px ' + y + 'px', backgroundSize: spacing + ' ' + spacing }),
    [x, y, spacing],
  )
}
type SurfaceProps = {
  workspace: CanvasWorkspaceController['activeWorkspace']
  b: Board
  edit: (id: string) => void
}
function Surface({ b, edit, workspace }: SurfaceProps) {
  const clipboard = useBoardClipboard(b, workspace?.id ?? '')
  const g = useGestures(b)
  const fit = useFit(b)
  const surfaceStyle = useSurfaceStyle(b)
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
      style={surfaceStyle}
      onClickCapture={g.click}
      onDoubleClickCapture={g.preventMenuRepeat}
      onDoubleClick={g.doubleClick}
      onPointerDown={g.down}
      onPointerMove={g.move}
      onPointerUp={g.up}
      onPointerCancel={g.cancel}
      onKeyDown={surfaceKey(b, g)}
      onKeyUp={g.release}
      onBlur={g.release}
      onContextMenu={contextMenu(b, g)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        attach(b, e.dataTransfer.files[0], screenToWorld(b.view, point(e)))
      }}
      onCopy={clipboard.copy}
      onPaste={(e) => {
        if (clipboard.paste(e)) return
        const text = e.clipboardData.getData('text/plain')
        if (text) b.add('text', undefined, { content: text })
        else attach(b, e.clipboardData.files[0])
      }}
    >
      <GraphLayer b={b} g={g} edit={edit} />
      {!b.current.nodes.length && (
        <div className={styles.empty}>
          <strong>从一个节点开始</strong>
          <p>双击空白处添加节点，或拖入图片、音频和视频</p>
        </div>
      )}
      {!g.menu && <Legend b={b} close={g.cancel} />}
      {g.wiring && (
        <div className={styles.hint} role="status">
          {b.link ? '选择目标节点 · Esc 取消' : '选择来源节点 · Esc 取消'}
        </div>
      )}
      <Rail workspace={workspace?.id ?? ''} b={b} g={g} fit={fit} edit={edit} />
      <Zoom b={b} fit={fit} g={g} />
    </div>
  )
}

function Bar({ b, state, canvas, cyHref }: { b: Board } & Props) {
  const { links, assistant, tools, trigger, show, open, dismiss } = usePanels()
  return (
    <>
      <div className={styles.bar + ' ' + studio.toolbar}>
        <ShowLayers />
        <Jump name="画布库" dirty={state.canWrite && b.dirty} />
        <strong title={canvas.name}>{canvas.name}</strong>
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
        <ClearBoard b={b} />
        <button
          className={styles.primary}
          data-testid="board-save"
          disabled={b.locked || !b.dirty}
          onClick={() => void state.editor.saveBoard(b.snapshot, b.pendingImports)}
        >
          保存画布
        </button>
      </div>
      {links && (
        <CreativeLinks cyHref={cyHref} state={state} b={b} trigger={tools} close={() => show(false)} />
      )}
      {assistant && <BoardAssistant state={state} canvas={canvas} dirty={b.dirty} close={dismiss} />}
    </>
  )
}

function useUnsavedChanges(dirty: boolean, changed: (dirty: boolean) => void) {
  useEffect(() => {
    changed(dirty)
    if (!dirty) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, changed])
}

function boardStatus(canWrite: boolean, dirty: boolean) {
  if (!canWrite) return '只读'
  return dirty ? '有未保存的修改' : '已保存'
}

function boardShortcut(state: CanvasWorkspaceController, b: Board, enabled: boolean) {
  return function shortcut(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (enabled && !b.locked) void state.editor.saveBoard(b.snapshot, b.pendingImports)
    }
  }
}
function useInspectorFocus(id: string, surface: Board['surface']) {
  const previous = useRef(id)
  useEffect(() => {
    if (previous.current && !id && document.activeElement === document.body)
      surface.current?.focus({ preventScroll: true })
    previous.current = id
  }, [id, surface])
}
function boardMessage(state: CanvasWorkspaceController, message: string) {
  const status = state.collection.actionState
  if (status.state === 'error') return status.message
  return message || (status.state === 'success' ? status.message : '')
}
type BoardProps = Props & { layers: HTMLDivElement | null; changed: (v: boolean) => void }
export function CanvasBoard(props: BoardProps) {
  const { canvas, state, changed, cyHref, layers } = props
  const board = useBoardSpace()
  const b = useBoard(canvas.document, !state.canWrite || state.busy !== null)
  const [id, edit] = useState('')
  useInspectorFocus(id, b.surface)
  const node = b.current.nodes.find((n) => n.id === id)
  const [draftChanged, markDraft] = useState(false)
  const imageScope = useMemo(() => ({ canvas, state, editing: !!node }), [canvas, state, node])
  const dirty = state.canWrite && (b.dirty || draftChanged)
  useUnsavedChanges(dirty, changed)
  return (
    <section
      ref={board}
      className={styles.board}
      onKeyDown={boardShortcut(state, b, dirty && !node)}
      onChangeCapture={node ? () => markDraft(true) : undefined}
    >
      <LayerBrowser board={b} slot={layers} />
      <WorkspaceLayout
        variant="canvas"
        label="无限画布工作区"
        toolbar={<Bar cyHref={cyHref} b={b} state={state} canvas={canvas} />}
        {...(node && {
          inspector: {
            label: '节点检查器',
            open: true,
            children: (
              <BoardInspector
                node={node}
                b={b}
                close={() => {
                  markDraft(false)
                  edit('')
                }}
              />
            ),
          },
        })}
      >
        <ImageScope.Provider value={imageScope}>
          <Surface b={b} edit={edit} workspace={state.activeWorkspace} />
        </ImageScope.Provider>
        {b.pending && !b.locked && <ConnectionMenu b={b} anchor={b.pending.anchor} />}
      </WorkspaceLayout>
      <footer role="status" data-testid="board-status">
        {boardStatus(state.canWrite, dirty)} · v{canvas.version}　{boardMessage(state, b.message)}
      </footer>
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

function surfaceKey(b: Board, g: Gestures) {
  return (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = e.target
    if (
      el instanceof Element &&
      el.matches('[data-node],[data-edge]') &&
      ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu')
    ) {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const anchor = point({
        currentTarget: e.currentTarget,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
      })
      const node = el.getAttribute('data-node')
      g.cancel()
      if (node) b.select([node])
      g.setMenu(node ? { ...anchor, node } : { ...anchor, edge: el.getAttribute('data-edge')! })
      return
    }
    g.key(e)
  }
}
function contextMenu(b: Board, g: Gestures) {
  return (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    g.cancel()
    const node = e.target instanceof Element && e.target.closest<HTMLElement>('[data-node]')?.dataset.node
    const edge = e.target instanceof Element && e.target.getAttribute('data-edge')
    if (edge) return g.setMenu({ ...point(e), edge })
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
