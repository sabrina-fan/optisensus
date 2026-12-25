'use client'

import { useState } from 'react'
import { formatIso, revisionActionLabel, shortDigest } from '../../../../../../lib/edit-revision-model.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import styles from './edit-revision.module.css'

function RevisionListItem({
  rev,
  isCurrent,
}: {
  rev: RevisionWorkspaceData['revisions'][number]
  isCurrent: boolean
}) {
  return (
    <li
      className={styles.item}
      data-testid="rev-revision-item"
      data-revision={String(rev.revision)}
      data-action={rev.action}
    >
      <div className={styles.itemHead}>
        <strong>
          R{rev.revision} · {revisionActionLabel(rev.action)} · {rev.recipe.title}
        </strong>
        <span className={isCurrent ? styles.tagActive : styles.tagMuted}>流程 v{rev.flowVersion}</span>
      </div>
      <span className={styles.note}>{rev.summary}</span>
      <span className={styles.code}>
        模板 v{rev.templateVersion}（{shortDigest(rev.templateSnapshotHash)}）· 素材 {rev.assetFileName}（
        {shortDigest(rev.assetSha256)}）
      </span>
      <span className={styles.code}>
        快照 {rev.animationSnapshotId}（{shortDigest(rev.animationSnapshotDigest)}）·{' '}
        {formatIso(rev.createdAt)}
      </span>
      {rev.renders.length > 0 ? (
        <div className={styles.note} data-testid="rev-historical-renders">
          历史渲染：
          {rev.renders.map((r) => `${r.mode} ${r.renderId} (${shortDigest(r.outputSha256)})`).join('；')}
        </div>
      ) : null}
    </li>
  )
}

function ApprovalHistorySection({ approvals }: { approvals: RevisionWorkspaceData['approvals'] }) {
  return (
    <div>
      <h3>CY-006 审批历史（全量追溯）</h3>
      {approvals.length === 0 ? (
        <p className={styles.note}>暂无审批记录。</p>
      ) : (
        <ul className={styles.list} data-testid="rev-approvals-history">
          {approvals.map((app) => (
            <li key={app.id} className={styles.item} data-testid="rev-approval-item" data-status={app.status}>
              <div className={styles.itemHead}>
                <strong>
                  {app.stage} · {app.decision} · v{app.version}
                </strong>
                <span className={app.status === 'active' ? styles.tagActive : styles.tagMuted}>
                  {app.status}
                </span>
              </div>
              <span className={styles.code}>
                审核人 {app.actorUserId} · 快照 {shortDigest(app.snapshotDigest)}
                {app.invalidationReason ? ` · 失效原因：${app.invalidationReason}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function UndoControls({
  canWrite,
  canUndo,
  busy,
  onUndo,
}: {
  canWrite: boolean
  canUndo: boolean
  busy: string | null
  onUndo: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <>
      <label className={styles.field}>
        <span>撤销原因</span>
        <input
          type="text"
          value={reason}
          disabled={!canWrite || !canUndo}
          onChange={(e) => setReason(e.target.value)}
          placeholder="填写撤销原因，撤销将生成新修订并使本轮旧审批失效"
          data-testid="rev-undo-reason-input"
        />
      </label>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={!canWrite || !canUndo || busy !== null}
          onClick={() => {
            onUndo(reason)
            setReason('')
          }}
          data-testid="rev-undo-button"
        >
          {busy === 'undo' ? '正在撤销…' : '撤销上一修订'}
        </button>
      </div>
    </>
  )
}

export function RevisionHistoryPanel({
  data,
  canWrite,
  busy,
  onUndo,
}: {
  data: RevisionWorkspaceData
  canWrite: boolean
  busy: string | null
  onUndo: (reason: string) => void
}) {
  const canUndo = data.revisions.length > 1 && data.currentRevision.parentRevision !== null
  return (
    <section className={styles.panel} data-testid="rev-history-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>版本链与可追溯历史</p>
          <h2>成片、素材与审批历史</h2>
        </div>
        <span className={styles.badge} data-testid="rev-revision-count">
          {data.revisions.length} 个修订
        </span>
      </div>
      <UndoControls canWrite={canWrite} canUndo={canUndo} busy={busy} onUndo={onUndo} />
      <ul className={styles.list} data-testid="rev-revisions-list">
        {data.revisions.map((rev) => (
          <RevisionListItem
            key={rev.id}
            rev={rev}
            isCurrent={rev.revision === data.currentRevision.revision}
          />
        ))}
      </ul>
      <ApprovalHistorySection approvals={data.approvals} />
    </section>
  )
}
