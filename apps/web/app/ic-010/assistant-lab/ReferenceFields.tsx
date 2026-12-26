import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { useRunExecution } from './use-run-panel.ts'
import type { useMediaChat } from './use-media-chat.ts'
import styles from './AssistantLab.module.css'
export function ReferenceFields({
  state,
  canvas,
  readable,
}: {
  state: ReturnType<typeof useMediaChat> | ReturnType<typeof useRunExecution>
  canvas: CanvasProject | null
  readable: readonly string[]
}) {
  const nodes = canvas?.document.nodes.filter((node) => readable.includes(node.id)) ?? []
  return (
    <>
      {' '}
      {nodes.length ? (
        <div className={styles.row} role="group" aria-label="本轮引用节点">
          <span className={styles.muted}>本轮引用</span>
          {nodes.map((node) => (
            <label className={styles.field} key={node.id}>
              <input
                type="checkbox"
                disabled={state.running || ('pending' in state && state.pending)}
                checked={state.selectedNodeIds.includes(node.id)}
                onChange={() => state.toggle(node.id)}
              />
              {node.title}
            </label>
          ))}
        </div>
      ) : null}
    </>
  )
}
