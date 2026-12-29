'use client'

import { formatTimestamp, recipeBadge, shortDigest } from '../../../../../../lib/animation-model.ts'
import type { AnimationSnapshotView } from '../../../../../../lib/animation-types.ts'
import styles from './animation.module.css'
import snapshotStyles from './animation-snapshot.module.css'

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
        <h2>快照版本</h2>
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

function SnapshotSummary({ snapshot }: { snapshot: AnimationSnapshotView }) {
  return (
    <>
      <span className={snapshotStyles.snapshotTitle}>{snapshot.title}</span>
      <span className={snapshotStyles.snapshotMeta}>
        模板「{snapshot.template.name}」v{snapshot.template.version} · {snapshot.recipe.label} ·{' '}
        {snapshot.timeline.width}×{snapshot.timeline.height} @ {snapshot.timeline.fps}fps ·{' '}
        <span className={snapshotStyles.frameCount}>{snapshot.timeline.frames} 帧</span>
      </span>
      <span className={snapshotStyles.snapshotDigest}>
        摘要 {shortDigest(snapshot.snapshotDigest, 16)} · {formatTimestamp(snapshot.createdAt)}
      </span>
    </>
  )
}
export function AnimationSnapshotList({
  canWrite,
  snapshots,
  selectedId,
  busy,
  onSelect,
  onRefresh,
}: {
  canWrite: boolean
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
          {canWrite ? '创建快照后可预览和正式渲染。' : '暂无快照。成员发布后可刷新查看。'}
        </p>
      ) : null}
      <ol className={snapshotStyles.snapshotList} data-testid="animation-snapshot-list">
        {snapshots.map((snapshot) => {
          const active = snapshot.snapshotId === selectedId
          return (
            <li key={snapshot.snapshotId}>
              <button
                type="button"
                className={active ? snapshotStyles.snapshotItemActive : snapshotStyles.snapshotItem}
                data-testid="animation-snapshot-item"
                data-snapshot-id={snapshot.snapshotId}
                data-digest={snapshot.snapshotDigest}
                data-template-id={snapshot.template.templateId}
                data-template-version={snapshot.template.version}
                data-template-snapshot-hash={snapshot.template.snapshotHash}
                data-effect={snapshot.effect}
                data-recipe={recipeBadge(snapshot.recipe)}
                data-title={snapshot.title}
                aria-pressed={active}
                data-active={String(active)}
                onClick={() => onSelect(snapshot.snapshotId)}
              >
                <SnapshotSummary snapshot={snapshot} />
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
