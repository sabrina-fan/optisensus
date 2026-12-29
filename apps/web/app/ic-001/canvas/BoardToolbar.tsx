import { focusSection } from './CanvasStudio.tsx'
import { useRef, useState, type RefObject } from 'react'
import { screenToWorld } from '../../ic-002/canvas-lab/viewport.ts'
import type { Board } from './use-board.ts'
import type { useGestures } from './use-board-gestures.ts'
import { BoardMap } from './BoardMap.tsx'
import { BoardIcon } from './BoardIcon.tsx'
import { Creator } from './BoardTools.tsx'
import { useToolPopup } from './use-tool-popup.ts'
import styles from './Board.module.css'

type Gestures = ReturnType<typeof useGestures>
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
export function Rail({
  b,
  g,
  fit,
  edit,
}: {
  b: Board
  g: Gestures
  fit: () => void
  edit: (id: string) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const mapButton = useRef<HTMLButtonElement>(null)
  const [map, show] = useState(false)
  function mapKey(event: React.KeyboardEvent) {
    if (!map || event.key !== 'Escape') return
    event.stopPropagation()
    show(false)
    mapButton.current?.focus()
  }
  return (
    <>
      <div className={styles.rail} role="group" aria-label="画布操作">
        <button
          className={styles.primary}
          ref={trigger}
          aria-expanded={!!g.menu && !g.menu.node}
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
        <button
          ref={mapButton}
          onKeyDown={mapKey}
          aria-label="地图"
          title="地图"
          aria-pressed={map}
          onClick={() => show(!map)}
        >
          <BoardIcon name="地图" />
        </button>
        <Tool name="适应" label="适应画布" onClick={fit} />
      </div>
      {map && <BoardMap b={b} onKeyDown={mapKey} />}
      {g.menu && <Menu b={b} g={g} edit={edit} trigger={trigger} />}
    </>
  )
}
function Menu({
  b,
  g,
  edit,
  trigger,
}: {
  b: Board
  g: Gestures
  edit: (id: string) => void
  trigger: RefObject<HTMLButtonElement | null>
}) {
  const panel = useToolPopup(trigger, g.cancel)
  function dismiss() {
    g.cancel()
    const target = g.menu?.node ? b.surface.current : trigger.current
    target?.focus()
  }
  if (!g.menu) return null
  const point = screenToWorld(b.view, g.menu)
  const node = b.current.nodes.find((n) => n.id === g.menu?.node)
  return (
    <div
      ref={panel}
      onKeyDown={(event) => {
        if (event.key === 'Escape') dismiss()
        // Leave the board's save shortcut available without forwarding edit commands.
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') return
        event.stopPropagation()
      }}
      onPaste={(event) => event.stopPropagation()}
      data-panel
      className={styles.menu}
      style={{
        left: Math.max(6, Math.min(b.size().x - 190, g.menu.x)),
        top: Math.max(5, Math.min(g.menu.y, b.size().y - 365)),
      }}
    >
      {node ? (
        <NodeActions b={b} node={node} edit={edit} close={g.cancel} />
      ) : (
        <Creator b={b} point={point} close={g.cancel} />
      )}
      <button onClick={dismiss}>取消</button>
    </div>
  )
}

function jumpTo(id: string, trigger: HTMLButtonElement) {
  const target = document.getElementById(id)
  if (!target) return
  const pane = target.closest('aside')
  const previous = pane?.scrollTop ?? 0
  function back(event: KeyboardEvent) {
    if (event.key === 'Escape' || (event.key === 'Tab' && event.shiftKey)) {
      event.preventDefault()
      if (pane) pane.scrollTop = previous
      trigger.focus({ preventScroll: true })
      trigger.closest('#canvas-stage')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  focusSection(id)
  target.addEventListener('keydown', back)
  target.addEventListener('blur', () => target.removeEventListener('keydown', back), { once: true })
}
export function Jump({ name, dirty }: { name: '画布库' | '节点工具'; dirty: boolean }) {
  const id = name === '画布库' ? 'canvas-library' : 'canvas-project-tools'
  return (
    <button
      aria-label={name}
      disabled={dirty}
      title={dirty ? name + ' · 请先保存画布' : name}
      onClick={(e) => jumpTo(id, e.currentTarget)}
    >
      <BoardIcon name={name} />
      {name}
    </button>
  )
}

function NodeActions({
  b,
  node,
  edit,
  close,
}: {
  b: Board
  node: Board['current']['nodes'][number]
  edit: (id: string) => void
  close: () => void
}) {
  return (
    <div className={styles.palette} role="group" aria-label="节点操作">
      <button
        onClick={() => {
          close()
          edit(node.id)
        }}
      >
        节点属性
      </button>
      <button
        disabled={b.locked}
        onClick={() => {
          close()
          b.duplicate(node)
        }}
      >
        复制节点
      </button>
      <button
        disabled={b.locked}
        onClick={() => {
          close()
          b.remove()
        }}
      >
        {node.type === 'group' ? '解散分组' : '删除节点'}
      </button>
    </div>
  )
}
