'use client'

import { shortDigest } from '../../../../../../lib/script-video-model.ts'
import type { ScriptVideoWorkspaceController } from './use-script-video-workspace.ts'
import styles from './script-video.module.css'

export function CopyListPanel({ controller }: { controller: ScriptVideoWorkspaceController }) {
  const state = controller.state
  const busy = state.busy !== null
  return (
    <section className={styles.panel} data-testid="script-video-copies">
      <div className={styles.panelHead}>
        <div>
          <h2>我的副本</h2>
        </div>
        <span className={styles.badge} data-testid="script-video-copy-count">
          {state.copies.length} 个
        </span>
      </div>

      {state.copies.length === 0 ? (
        <p className={styles.empty} data-testid="script-video-copy-empty">
          暂无个人副本。副本仅自己可见，编辑不会影响示例。
        </p>
      ) : (
        <ul className={styles.copyList}>
          {state.copies.map((copy) => {
            const selected = copy.copyId === state.selectedCopyId
            return (
              <li key={copy.copyId}>
                <button
                  type="button"
                  className={selected ? styles.copyItemActive : styles.copyItem}
                  data-testid="script-video-copy-item"
                  data-copy-id={copy.copyId}
                  data-version={copy.latestVersion}
                  aria-pressed={selected}
                  data-selected={String(selected)}
                  disabled={busy}
                  onClick={() => void controller.selectCopy(copy.copyId)}
                >
                  <span className={styles.copyName}>{copy.name}</span>
                  <span className={styles.copyMeta}>
                    v{copy.latestVersion} · {shortDigest(copy.copyId, 10)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
