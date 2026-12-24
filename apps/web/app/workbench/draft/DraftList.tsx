'use client'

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
      className="gallery-card draft-list-item"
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
        className="draft-open-button"
        data-testid="draft-open"
        disabled={busyKey !== undefined}
        onClick={() => void onOpen(draft.draftId)}
      >
        <strong className="gallery-card-title">{draft.title}</strong>
        <span className="draft-list-meta">
          {draftStatusLabel(draft.status)} · 版本 {draft.currentVersion}
          {draft.publishedVersion === null ? '' : ` · 已发布 ${draft.publishedVersion}`}
        </span>
        <span className="draft-list-meta">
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
    <section className="gallery-section" data-testid="draft-list-section">
      <div className="gallery-section-head">
        <div>
          <h3>业务库草稿列表</h3>
          <p className="gallery-hint">按当前项目隔离；断开中台时仍可回读已保存的标题、版本与引用状态。</p>
        </div>
        <span className="count-badge" data-testid="draft-count">
          {drafts.length} 份草稿
        </span>
      </div>
      {drafts.length === 0 ? (
        <p className="gallery-empty" data-testid="draft-empty">
          当前项目暂无草稿，可先保存一份离线草稿。
        </p>
      ) : (
        <ul className="gallery-card-list" data-testid="draft-list">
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
