'use client'

import { formatIso, revisionActionLabel, shortDigest } from '../../../../../../lib/edit-revision-model.ts'
import type { RevisionWorkspaceData } from '../../../../../../lib/edit-revision-types.ts'
import { useRevisionUndoInput } from './revision-undo-input.ts'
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
        <span className={isCurrent ? styles.tagActive : styles.tagMuted}>
          {isCurrent ? '当前 · ' : ''}流程 v{rev.flowVersion}
        </span>
      </div>
      <span className={styles.note}>
        {rev.assetFileName} · {formatIso(rev.createdAt)}
      </span>
      <details className={styles.diagnostics}>
        <summary>素材与渲染记录</summary>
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
      </details>
    </li>
  )
}

function ApprovalHistorySection({ approvals }: { approvals: RevisionWorkspaceData['approvals'] }) {
  return (
    <div>
      <h3>审批记录</h3>
      {approvals.length === 0 ? (
        <p className={styles.note}>暂无审批记录。</p>
      ) : (
        <ul className={styles.list} data-testid="rev-approvals-history">
          {approvals.map((app) => (
            <li key={app.id} className={styles.item} data-testid="rev-approval-item" data-status={app.status}>
              <div className={styles.itemHead}>
                <strong>
                  {app.stage === 'screenshots' ? '截图' : '样片'} ·{' '}
                  {app.decision === 'approved' ? '通过' : '驳回'} · v{app.version}
                </strong>
                <span className={app.status === 'active' ? styles.tagActive : styles.tagMuted}>
                  {
                    { active: '有效', invalidated: '已失效', revoked: '已撤销', rejected: '已驳回' }[
                      app.status
                    ]
                  }
                </span>
              </div>
              <details className={styles.diagnostics}>
                <summary>审核人与快照</summary>
                <span className={styles.code}>
                  审核人 {app.actorUserId} · 快照 {shortDigest(app.snapshotDigest)}
                  {app.invalidationReason ? ` · 失效原因：${app.invalidationReason}` : ''}
                </span>
              </details>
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
  onUndo: (reason: string) => Promise<boolean>
}) {
  const { reason, setReason, undo } = useRevisionUndoInput(onUndo)
  return (
    <>
      <label className={styles.field}>
        <span>撤销原因</span>
        <span className={styles.note}>
          {canUndo ? '撤销将生成新修订，本轮审批随之失效。' : '这是首个修订，还没有可恢复的上一版。'}
        </span>
        <input
          type="text"
          value={reason}
          disabled={!canWrite || !canUndo}
          onChange={(e) => setReason(e.target.value)}
          placeholder="为什么要恢复上一版？"
          data-testid="rev-undo-reason-input"
        />
      </label>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={!canWrite || !canUndo || busy !== null}
          onClick={() => void undo()}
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
  onUndo: (reason: string) => Promise<boolean>
}) {
  const canUndo = data.revisions.length > 1 && data.currentRevision.parentRevision !== null
  return (
    <section className={styles.panel} id="cy-versions" tabIndex={-1} data-testid="rev-history-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>03 · 对照与撤销</p>
          <h2>版本历史</h2>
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
