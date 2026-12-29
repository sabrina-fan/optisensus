'use client'

import {
  historyDigestShort,
  historyEntryStateLabel,
  historyExpiryFact,
  historyOutputSummary,
  historyPresentedAccess,
  historyReferenceCountLabel,
  historyVersionLabel,
  type HistoryAccessGrant,
} from '../../../../../../lib/project-history-model.ts'
import type { ProjectHistoryEntry } from '../../../../../../lib/project-history-types.ts'
import { HistoryAccessPanel } from './HistoryAccessPanel.tsx'
import styles from './history.module.css'

export type HistoryEntryHandlers = {
  onSelect: (historyId: string) => void
  onCreateAccess: (historyId: string, purpose: 'preview' | 'download') => void
  onAddReference: (historyId: string) => void
  onRequestDelete: (entry: ProjectHistoryEntry) => void
  onRestore: (historyId: string) => void
}

function EntryHeader({
  entry,
  now,
  selected,
  onSelect,
}: {
  entry: ProjectHistoryEntry
  now: Date
  selected: boolean
  onSelect: (historyId: string) => void
}) {
  return (
    <div className={styles.entryHead}>
      <div>
        <p className={styles.eyebrow}>
          V{entry.versionNo} · {entry.category} · {entry.styleName}
        </p>
        <button
          type="button"
          className={styles.titleButton}
          data-testid="history-select-entry"
          data-selected={String(selected)}
          onClick={() => onSelect(entry.historyId)}
        >
          {historyVersionLabel(entry)}
        </button>
      </div>
      <span
        className={entry.purged || entry.deleted ? styles.tagMuted : styles.tagDone}
        data-testid="history-entry-status"
      >
        {historyEntryStateLabel(entry, now)}
      </span>
    </div>
  )
}

function EntryFacts({ entry }: { entry: ProjectHistoryEntry }) {
  return (
    <>
      {' '}
      <dl className={styles.facts}>
        <div>
          <dt>成片</dt>
          <dd>
            {entry.fileName} · {historyOutputSummary(entry)}
          </dd>
        </div>
        <div>
          <dt>到期</dt>
          <dd data-testid="history-entry-expiry">{historyExpiryFact(entry)}</dd>
        </div>
        <div>
          <dt>引用</dt>
          <dd data-testid="history-entry-reference-count">
            {historyReferenceCountLabel(entry.activeReferenceCount)}
          </dd>
        </div>
      </dl>
      <details className={styles.info}>
        <summary>来源与摘要 · {historyDigestShort(entry.outputSha256)}</summary>
        <dl className={styles.facts}>
          <div>
            <dt>原片摘要</dt>
            <dd>{entry.outputSha256}</dd>
          </div>
          <div>
            <dt>确认记录</dt>
            <dd>{entry.sourceApprovalId ?? '—'}</dd>
          </div>
          <div>
            <dt>来源流程</dt>
            <dd>
              {entry.sourceEditId} · v{entry.sourceFlowVersion}
            </dd>
          </div>
          <div>
            <dt>渲染</dt>
            <dd>{entry.renderId}</dd>
          </div>
        </dl>
      </details>
    </>
  )
}

function AccessButtons({
  historyId,
  blocked,
  onCreateAccess,
}: {
  historyId: string
  blocked: boolean
  onCreateAccess: HistoryEntryHandlers['onCreateAccess']
}) {
  return (
    <>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="history-create-preview"
        disabled={blocked}
        onClick={() => onCreateAccess(historyId, 'preview')}
      >
        获取预览链接
      </button>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="history-create-download"
        disabled={blocked}
        onClick={() => onCreateAccess(historyId, 'download')}
      >
        获取下载链接
      </button>
    </>
  )
}

function ReferenceButtons({
  entry,
  blocked,
  canWrite,
  handlers,
}: {
  entry: ProjectHistoryEntry
  blocked: boolean
  canWrite: boolean
  handlers: HistoryEntryHandlers
}) {
  if (!canWrite) return null
  const disabled = blocked
  return (
    <>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="history-add-reference"
        disabled={disabled}
        onClick={() => handlers.onAddReference(entry.historyId)}
      >
        设为参考
      </button>
      {entry.deleted && !entry.purged ? (
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="history-restore-button"
          disabled={disabled || !entry.restorable}
          title={entry.restorable ? '恢复并比对原片摘要' : '已到期或清理，无法恢复'}
          onClick={() => handlers.onRestore(entry.historyId)}
        >
          恢复并比对原片摘要
        </button>
      ) : null}
      {!entry.deleted && !entry.purged ? (
        <button
          type="button"
          className="os-button os-button--ghost"
          data-testid="history-delete-button"
          disabled={disabled}
          onClick={() => handlers.onRequestDelete(entry)}
        >
          删除
        </button>
      ) : null}
    </>
  )
}

function EntryActions({
  entry,
  busy,
  canWrite,
  handlers,
}: {
  entry: ProjectHistoryEntry
  busy: string | null
  canWrite: boolean
  handlers: HistoryEntryHandlers
}) {
  const blocked = busy !== null
  const accessBlocked = blocked || entry.deleted || entry.purged
  return (
    <div className={styles.actions}>
      <AccessButtons
        historyId={entry.historyId}
        blocked={accessBlocked}
        onCreateAccess={handlers.onCreateAccess}
      />
      <ReferenceButtons entry={entry} blocked={blocked} canWrite={canWrite} handlers={handlers} />
    </div>
  )
}

export function HistoryEntryCard({
  entry,
  now,
  access,
  busy,
  canWrite,
  selected,
  handlers,
}: {
  entry: ProjectHistoryEntry
  now: Date
  access: HistoryAccessGrant | undefined
  busy: string | null
  canWrite: boolean
  selected: boolean
  handlers: HistoryEntryHandlers
}) {
  const accessShown = historyPresentedAccess(entry, access, now)
  return (
    <article
      className={styles.entry}
      data-testid="history-entry"
      data-history-id={entry.historyId}
      data-version-no={String(entry.versionNo)}
      data-deleted={String(entry.deleted)}
      data-expired={String(entry.expired)}
      data-restorable={String(entry.restorable)}
      data-purged={String(entry.purged)}
      data-reference-count={String(entry.activeReferenceCount)}
    >
      <EntryHeader entry={entry} now={now} selected={selected} onSelect={handlers.onSelect} />
      <EntryFacts entry={entry} />
      <EntryActions entry={entry} busy={busy} canWrite={canWrite} handlers={handlers} />
      {accessShown ? <HistoryAccessPanel entry={entry} access={accessShown} /> : null}
    </article>
  )
}
