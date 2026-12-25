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
          <p className={styles.eyebrow}>个人副本</p>
          <h2>我的脚本副本</h2>
        </div>
        <span className={styles.badge} data-testid="script-video-copy-count">
          {state.copies.length} 个
        </span>
      </div>
      <p className={styles.small}>副本按当前账号隔离：多人各自编辑自己的副本，不更改示例或他人版本。</p>
      {state.copies.length === 0 ? (
        <p className={styles.empty} data-testid="script-video-copy-empty">
          还没有个人副本。请在左侧只读示例中点击「另存个人副本」。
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
