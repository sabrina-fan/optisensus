import type { DirectorLabController } from './use-director-lab.ts'
import styles from './DirectorLab.module.css'

export function ScenePanel({ controller }: { controller: DirectorLabController }) {
  const { scene } = controller.project
  const { updateScene } = controller.actions
  return (
    <section className={styles.sidePanel} aria-label="场景">
      <div className={styles.sectionHead}>
        <h3>场景</h3>
        <span className={styles.muted}>网格仅在预览中显示</span>
      </div>
      <div className={styles.buttonRow}>
        <label className={styles.buttonRow}>
          背景颜色
          <input
            type="color"
            value={scene.backgroundColor}
            onChange={(event) => updateScene({ backgroundColor: event.currentTarget.value })}
          />
        </label>
        <label className={styles.buttonRow}>
          <input
            type="checkbox"
            checked={scene.showGrid}
            onChange={(event) => updateScene({ showGrid: event.currentTarget.checked })}
          />
          显示网格
        </label>
      </div>
    </section>
  )
}
