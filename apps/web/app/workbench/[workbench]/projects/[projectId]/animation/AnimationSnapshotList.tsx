'use client'

import { formatTimestamp, recipeBadge, shortDigest } from '../../../../../../lib/animation-model.ts'
import type { AnimationSnapshotView } from '../../../../../../lib/animation-types.ts'
import styles from './animation.module.css'

function SnapshotListHeader({
  count,
  busy,
  onRefresh,
}: {
  count: number
  busy: string | null
  onRefresh: () => void
}) {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>版本冻结</p>
        <h2>动画快照</h2>
        <p className={styles.note}>每个快照固定当时的模板版本、模板内容与输入素材；可随时回看旧快照。</p>
      </div>
      <div className={styles.headActions}>
        <span className={styles.badge} data-testid="animation-snapshot-count">
          {count} 个快照
        </span>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={busy !== null}
          data-testid="animation-refresh"
          onClick={onRefresh}
        >
          {busy === 'refreshing' ? '刷新中…' : '刷新'}
        </button>
      </div>
    </div>
  )
}

export function AnimationSnapshotList({
  snapshots,
  selectedId,
  busy,
  onSelect,
  onRefresh,
}: {
  snapshots: readonly AnimationSnapshotView[]
  selectedId: string
  busy: string | null
  onSelect: (snapshotId: string) => void
  onRefresh: () => void
}) {
  return (
    <section className={styles.panel} data-testid="animation-snapshot-panel">
      <SnapshotListHeader count={snapshots.length} busy={busy} onRefresh={onRefresh} />
      {snapshots.length === 0 ? (
        <p className={styles.note} data-testid="animation-snapshot-empty">
          尚未创建动画快照。选择启用中的模板与图片素材后创建第一份快照。
        </p>
      ) : null}
      <ol className={styles.snapshotList} data-testid="animation-snapshot-list">
        {snapshots.map((snapshot) => {
          const active = snapshot.snapshotId === selectedId
          return (
            <li key={snapshot.snapshotId}>
              <button
                type="button"
                className={active ? styles.snapshotItemActive : styles.snapshotItem}
                data-testid="animation-snapshot-item"
                data-snapshot-id={snapshot.snapshotId}
                data-digest={snapshot.snapshotDigest}
                data-template-id={snapshot.template.templateId}
                data-template-version={snapshot.template.version}
                data-template-snapshot-hash={snapshot.template.snapshotHash}
                data-effect={snapshot.effect}
                data-recipe={recipeBadge(snapshot.recipe)}
                data-title={snapshot.title}
                data-active={String(active)}
                onClick={() => onSelect(snapshot.snapshotId)}
              >
                <span className={styles.snapshotTitle}>{snapshot.title}</span>
                <span className={styles.snapshotMeta}>
                  模板「{snapshot.template.name}」v{snapshot.template.version} · {snapshot.recipe.label} ·{' '}
                  {snapshot.timeline.width}×{snapshot.timeline.height} @ {snapshot.timeline.fps}fps ·{' '}
                  {snapshot.timeline.frames} 帧
                </span>
                <span className={styles.snapshotDigest}>
                  摘要 {shortDigest(snapshot.snapshotDigest, 16)} · {formatTimestamp(snapshot.createdAt)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
