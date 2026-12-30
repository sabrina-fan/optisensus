import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useWorkbenchSession } from '../../workbench/WorkbenchSessionProvider.tsx'
import type { CanvasDocument } from '../../../lib/canvas-archive-types.ts'
import { kinds, type Kind } from './board-model.ts'
import type { Board } from './use-board.ts'
import { panelKey, panelWidth, loadPanel, savePanel, shortcuts, minimum, maximum } from './board-actions.ts'
import styles from './Board.module.css'
import ui from './BoardActions.module.css'

type Panel = CanvasDocument['sidePanel']
const fallback = { open: true, width: minimum }
export function useSidebar(id: string | undefined, initial: Panel = fallback) {
  const actor = useWorkbenchSession()?.user?.accountKey
  const key = actor && id ? panelKey(actor, id) : ''
  const [panel, set] = useState(fallback)
  useLayoutEffect(() => set(loadPanel(key, initial)), [key, initial])
  function update(next: Panel) {
    set(next)
    savePanel(key, next)
  }
  const style = useMemo(() => ({ '--side-width': panel.width + 'px' }) as React.CSSProperties, [panel.width])
  return {
    style,
    compact: !panel.open,
    collapse: (compact: boolean) => {
      if (panel.open === compact) update({ ...panel, open: !compact })
    },
    width: panel.width,
    resize: (width: number, finish: boolean) => {
      const next = { ...panel, width: panelWidth(width) }
      if (finish) update(next)
      else set(next)
    },
  }
}

export function ResizeSidebar({ width, resize }: Pick<ReturnType<typeof useSidebar>, 'width' | 'resize'>) {
  const drag = useRef<{ start: number; width: number } | null>(null)
  function finish(e: React.PointerEvent) {
    const active = drag.current
    if (!active) return
    drag.current = null
    resize(e.type === 'pointercancel' ? active.width : active.width + e.clientX - active.start, true)
  }
  return (
    <div
      role="separator"
      tabIndex={0}
      className={ui.grip}
      aria-label="调整侧栏宽度"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={minimum}
      aria-valuemax={maximum}
      onPointerDown={(e) => {
        if (e.button !== 0 || drag.current) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { start: e.clientX, width }
      }}
      onPointerMove={(e) => {
        if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
          resize(drag.current.width + e.clientX - drag.current.start, false)
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onKeyDown={(e) => {
        const values: Record<string, number> = {
          Home: minimum,
          End: maximum,
          ArrowLeft: width - 10,
          ArrowRight: width + 10,
        }
        const next = values[e.key]
        if (typeof next === 'number') {
          e.preventDefault()
          resize(next, true)
        }
      }}
    />
  )
}

export function BoardHelp() {
  const ref = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button
        type="button"
        aria-label="快捷键帮助"
        title="快捷键帮助"
        onClick={() => ref.current?.showModal()}
      >
        ?
      </button>
      <dialog
        data-panel
        className={styles.dialog + ' ' + ui.help}
        ref={ref}
        aria-label="画布快捷键"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <strong>画布快捷键</strong>
          <button type="button" onClick={() => ref.current?.close()}>
            关闭
          </button>
        </header>
        <dl>
          {shortcuts.map(([keys, label]) => (
            <div key={keys}>
              <dt>{label}</dt>
              <dd>
                <kbd>{keys}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </dialog>
    </>
  )
}

export function NodeInfo({ b }: { b: Board }) {
  const node = b.current.nodes.find((n) => n.id === b.current.selection[0])
  if (!b.info || !node) return null
  function close() {
    b.showInfo(false)
    b.surface.current?.focus({ preventScroll: true })
  }
  return (
    <section
      className={ui.info}
      data-panel
      aria-label="节点信息"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <header>
        <strong>节点信息</strong>
        <button aria-label="关闭节点信息" type="button" onClick={close}>
          ×
        </button>
      </header>
      <h3>{node.title}</h3>
      <dl>
        <div>
          <dt>类型</dt>
          <dd>{kinds[node.type as Kind] ?? node.type}</dd>
        </div>
        <div>
          <dt>位置</dt>
          <dd>
            {Math.round(node.position.x)}, {Math.round(node.position.y)}
          </dd>
        </div>
        <div>
          <dt>节点尺寸</dt>
          <dd>
            {Math.round(node.width)} × {Math.round(node.height)}
          </dd>
        </div>
        <div>
          <dt>关联连线</dt>
          <dd>
            {
              b.current.edges.filter((edge) => edge.fromNodeId === node.id || edge.toNodeId === node.id)
                .length
            }
          </dd>
        </div>
      </dl>
    </section>
  )
}
