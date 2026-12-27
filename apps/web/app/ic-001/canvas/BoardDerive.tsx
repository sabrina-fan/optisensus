import { createContext, useContext, useState, type ReactNode } from 'react'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import { ArchiveScope, useArchiveSources } from './BoardArchiveMedia.tsx'
import { MediaRangeDialog } from './MediaRangeDialog.tsx'
import { useCanvasDerive, type DeriveSource } from './use-canvas-derive.ts'
import styles from './CanvasArchive.module.css'

const Derive = createContext<ReturnType<typeof useCanvasDerive> | null>(null)

export function BoardDeriveScope({
  controller,
  dirty,
  children,
}: {
  controller: CanvasWorkspaceController
  dirty: boolean
  children: ReactNode
}) {
  const actions = useCanvasDerive({ controller, dirty })
  const { workspaceId, canvas } = controller.collection
  return (
    <ArchiveScope workspace={workspaceId} canvas={canvas}>
      <Derive.Provider value={actions}>
        {children}
        {actions.source && (
          <MediaRangeDialog
            src={actions.source.src}
            kind={actions.source.kind}
            title={actions.source.title}
            busy={controller.busy !== null}
            error={actions.error}
            onClose={actions.close}
            onApply={actions.apply}
          />
        )}
      </Derive.Provider>
    </ArchiveScope>
  )
}

function sourceOf(node: CanvasNode, sources: ReturnType<typeof useArchiveSources>): DeriveSource | undefined {
  const { id, type: kind, title } = node
  if (kind !== 'video' && kind !== 'audio') return
  const source = sources.get(id)
  if (!source || !source.canDerive || source.storageKey !== node.metadata.storageKey) return
  return { id, kind, title, src: source.url }
}

function Resume({ className }: { className?: string | undefined }) {
  const actions = useContext(Derive)
  if (!actions?.pending) return null
  return (
    <button
      type="button"
      className={className}
      disabled={actions.disabled}
      title={actions.reason || '使用原参数和原请求编号恢复'}
      onClick={actions.resume}
    >
      恢复媒体操作
    </button>
  )
}

export function BoardDeriveAction({ node, dirty }: { node: CanvasNode | undefined; dirty: boolean }) {
  const actions = useContext(Derive)
  const sources = useArchiveSources()
  if (!actions) return null
  if (actions.pending) return <Resume />
  const target = node && sourceOf(node, sources)
  if (!target) return null
  const label = target.kind === 'video' ? '剪辑视频' : '剪辑音频'
  return (
    <button
      type="button"
      disabled={actions.disabled || dirty}
      title={dirty ? '请先保存画布' : actions.reason || label}
      onClick={() => actions.open(target)}
    >
      {label}
    </button>
  )
}

export function BoardDerivePanel({ nodes }: { nodes: CanvasNode[] }) {
  const actions = useContext(Derive)
  const sources = useArchiveSources()
  const [choice, select] = useState('')
  const targets = nodes.map((n) => sourceOf(n, sources)).filter((t) => t !== undefined)
  const target = targets.find((n) => n.id === choice) ?? targets[0]
  if (!actions || (!target && !actions.pending)) return null
  return (
    <section className={styles.subPanel} data-testid="canvas-derive-panel">
      <h3>音视频剪辑</h3>
      {actions.pending ? (
        <Resume className={styles.button} />
      ) : (
        target && (
          <div className={styles.frameControls}>
            <label className={styles.frameField}>
              来源媒体
              <select className={styles.select} value={target.id} onChange={(e) => select(e.target.value)}>
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} · {t.kind === 'audio' ? '音频' : '视频'}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={styles.button}
              disabled={actions.disabled}
              onClick={() => actions.open(target)}
            >
              {target.kind === 'video' ? '截取视频或分离音轨' : '截取音频'}
            </button>
          </div>
        )
      )}
      <p className={styles.hint}>{hint(actions)}</p>
    </section>
  )
}

function hint(actions: ReturnType<typeof useCanvasDerive>) {
  return (
    actions.reason ||
    actions.error ||
    (actions.pending ? '上次操作尚未确认，请用原请求恢复。' : '生成新节点并保留原片与来源连线。')
  )
}
