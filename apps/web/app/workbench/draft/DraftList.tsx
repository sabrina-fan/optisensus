'use client'

import styles from './Draft.module.css'
import parts from '../CatalogParts.module.css'
import { draftAuthorizationLabel, draftStatusLabel, type DraftSummaryView } from '../../../lib/draft-model.ts'

function DraftListItem({
  draft,
  selected,
  busyKey,
  onOpen,
}: {
  draft: DraftSummaryView
  selected: boolean
  busyKey: string | undefined
  onOpen: (draftId: string) => Promise<void>
}) {
  return (
    <li
      className={styles.listItem}
      data-testid="draft-item"
      data-draft-id={draft.draftId}
      data-selected={String(selected)}
      data-status={draft.status}
      data-current-version={draft.currentVersion}
      data-authorization-state={draft.authorization.state}
      data-publishable={String(draft.publishable)}
      data-renderable={String(draft.renderable)}
      data-pending-count={draft.pendingReferenceCount}
      data-reselect-count={draft.needsReselectCount}
    >
      <button
        type="button"
        className={styles.openButton}
        aria-current={selected ? 'true' : undefined}
        data-testid="draft-open"
        disabled={busyKey !== undefined}
        onClick={() => void onOpen(draft.draftId)}
      >
        <strong className={parts.cardTitle}>{draft.title}</strong>
        <span className={styles.listMeta}>
          {draftStatusLabel(draft.status)} · 版本 {draft.currentVersion}
          {draft.publishedVersion === null ? '' : ` · 已发布 ${draft.publishedVersion}`}
        </span>
        <span className={styles.listMeta}>
          {draftAuthorizationLabel(draft.authorization)} · 待确认 {draft.pendingReferenceCount} · 需重选{' '}
          {draft.needsReselectCount}
        </span>
      </button>
    </li>
  )
}

export function DraftList({
  drafts,
  selectedId,
  busyKey,
  onOpen,
}: {
  drafts: readonly DraftSummaryView[]
  selectedId: string | undefined
  busyKey: string | undefined
  onOpen: (draftId: string) => Promise<void>
}) {
  return (
    <section data-testid="draft-list-section">
      <div className={styles.sectionHead}>
        <h3>草稿</h3>
        <span className="count-badge" data-testid="draft-count">
          {drafts.length} 份草稿
        </span>
      </div>
      {drafts.length === 0 ? (
        <p className={styles.empty} data-testid="draft-empty">
          当前项目暂无草稿，可先保存一份离线草稿。
        </p>
      ) : (
        <ul className={styles.cardList} data-testid="draft-list">
          {drafts.map((draft) => (
            <DraftListItem
              key={draft.draftId}
              draft={draft}
              selected={draft.draftId === selectedId}
              busyKey={busyKey}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
