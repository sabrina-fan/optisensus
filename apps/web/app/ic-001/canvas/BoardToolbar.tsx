import { sourceAsset, videoEdit } from './video-edit.ts'
import { BoardLibrary } from './BoardLibrary.tsx'
import { QuickBar } from './BoardQuick.tsx'
import { ImageCommands, useImageTools, type Choose } from './BoardImageTools.tsx'
import { settingsCopy } from './board-copy.ts'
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
type RailProps = { b: Board; g: Gestures; workspace: string; fit: () => void; edit: (id: string) => void }
export function Rail({ workspace, b, g, fit, edit }: RailProps) {
  const images = useImageTools(b, workspace)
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
          aria-expanded={!!g.menu && !g.menu.node && !g.menu.edge}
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
        <BoardLibrary b={b} hidden={!!g.menu} />
        <Tool name="适应" label="适应画布" onClick={fit} />
      </div>
      {map && <BoardMap b={b} onKeyDown={mapKey} />}
      {images.dialog}
      {!g.menu && <SelectedImage b={b} choose={images.choose} />}
      {g.menu && <Menu images={images} b={b} g={g} edit={edit} trigger={trigger} />}
    </>
  )
}
type MenuProps = {
  b: Board
  g: Gestures
  edit: (id: string) => void
  images: ReturnType<typeof useImageTools>
  trigger: RefObject<HTMLButtonElement | null>
}
function Menu({ images, b, g, edit, trigger }: MenuProps) {
  const panel = useToolPopup(trigger, g.cancel)
  function dismiss() {
    g.cancel()
    const target = g.menu?.node || g.menu?.edge ? b.surface.current : trigger.current
    target?.focus()
  }
  if (!g.menu) return null
  const edge = g.menu.edge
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
      {edge ? (
        <button
          disabled={b.locked}
          onClick={() => {
            g.cancel()
            b.commit({
              ...b.current,
              edges: b.current.edges.filter((item) => item.id !== edge),
              selection: [],
            })
          }}
        >
          删除连线
        </button>
      ) : node ? (
        <NodeActions images={images} b={b} node={node} edit={edit} close={g.cancel} />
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

type NodeActionsProps = {
  b: Board
  images: ReturnType<typeof useImageTools>
  node: Board['current']['nodes'][number]
  edit: (id: string) => void
  close: () => void
}
function NodeActions({ images, b, node, edit, close }: NodeActionsProps) {
  function inspect() {
    close()
    edit(node.id)
  }
  return (
    <div className={styles.palette} role="group" aria-label="节点操作">
      <button aria-label="节点属性" onClick={inspect}>
        节点属性
      </button>
      <ImageCommands
        store={(intent) => {
          close()
          images.store(intent)
        }}
        b={b}
        node={node}
        choose={(selection) => {
          close()
          images.choose(selection)
        }}
      />
      <ExtraActions edit={edit} b={b} close={close} node={node} images={images} />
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

function SelectedImage({ b, choose }: { b: Board; choose: Choose }) {
  if (b.current.selection.length !== 1) return null
  const node = b.current.nodes.find((n) => n.id === b.current.selection[0])
  if (!node || !['image', 'panorama', 'video', 'audio'].includes(node.type)) return null
  return <QuickBar b={b} choose={choose} node={node} />
}
function ExtraActions({ b, close, node, images, edit }: NodeActionsProps) {
  function startEdit() {
    if (b.locked) return
    close()
    try {
      const next = videoEdit(b.current, node)
      b.commit(next)
      edit(next.selection[0]!)
    } catch (error) {
      b.report(error instanceof Error ? error.message : '视频编辑失败')
    }
  }
  return (
    <>
      {sourceAsset(node) && (
        <button type="button" aria-label="编辑视频" disabled={b.locked} onClick={startEdit}>
          编辑视频
        </button>
      )}
      {node.type === 'group' && (
        <button
          aria-label="下载整组"
          disabled={b.locked}
          onClick={() => {
            close()
            images.download(node)
          }}
        >
          下载整组
        </button>
      )}
      {!['director', 'group'].includes(node.type) && (
        <button
          aria-label="复制生成配置"
          disabled={b.locked}
          onClick={() => {
            close()
            b.append(settingsCopy(node))
          }}
        >
          复制生成配置
        </button>
      )}
    </>
  )
}
