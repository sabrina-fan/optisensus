'use client'

import {
  approvalDecisionLabel,
  approvalStatusLabel,
  editModeLabel,
  editSecondsLabel,
  editStageLabel,
  editStageNameLabel,
  editTimestamp,
  eventActionLabel,
  eventDetailText,
  shortEditDigest,
} from '../../../../../../lib/edit-approval-model.ts'
import type {
  EditApprovalDetail,
  EditApprovalEvent,
  EditApprovalRecord,
} from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

function ApprovalRecordItem({ record }: { record: EditApprovalRecord }) {
  return (
    <li
      className={record.status === 'active' ? styles.recordActive : styles.record}
      data-testid="edit-approval-record"
      data-approval-id={record.id}
      data-stage={record.stage}
      data-decision={record.decision}
      data-status={record.status}
      data-version={String(record.version)}
      data-actor={record.actorUserId}
    >
      <div className={styles.recordHead}>
        <strong>
          {editStageNameLabel(record.stage)}阶段 · {approvalDecisionLabel(record.decision)}
        </strong>
        <span className={record.status === 'active' ? styles.tagActive : styles.tagMuted}>
          {approvalStatusLabel(record.status)}
        </span>
      </div>
      <span className={styles.listMeta}>
        版本 v{record.version} · 审核人 {record.actorUserId} · {editTimestamp(record.decidedAt)}
      </span>
      <span className={styles.listMeta}>
        快照摘要 {shortEditDigest(record.snapshotDigest)} · 样片 {shortEditDigest(record.sampleOutputSha256)}
      </span>
      {record.reason ? (
        <span className={styles.listMeta} data-testid="edit-approval-reason">
          原因：{record.reason}
        </span>
      ) : null}
      {record.status !== 'active' && record.invalidationReason ? (
        <span className={styles.listMeta} data-testid="edit-approval-invalidation">
          失效原因：{record.invalidationReason} · 失效于版本 v{record.invalidatedAtVersion ?? '—'}
        </span>
      ) : null}
    </li>
  )
}

const outcomeLabels: Record<EditApprovalEvent['outcome'], string> = {
  recorded: '已记录',
  approved: '已通过',
  rejected: '已退回',
  revoked: '已撤销',
}

function EventItem({ event }: { event: EditApprovalEvent }) {
  return (
    <li
      className={styles.record}
      data-testid="edit-approval-event"
      data-event-id={event.eventId}
      data-action={event.action}
      data-outcome={event.outcome}
      data-stage={event.stage}
      data-version={String(event.flowVersion)}
      data-actor={event.actorUserId}
    >
      <div className={styles.recordHead}>
        <strong>
          v{event.flowVersion} · {eventActionLabel(event.action)}
        </strong>
        <span className={styles.tagMuted}>{outcomeLabels[event.outcome]}</span>
      </div>
      <span className={styles.listMeta}>
        {event.stage === 'flow' ? '审批流程' : editStageLabel(event.stage)} · 操作人 {event.actorUserId} ·{' '}
        {editTimestamp(event.createdAt)}
      </span>
      <span className={styles.listMeta}>{eventDetailText(event)}</span>
      {event.reason ? <span className={styles.listMeta}>原因：{event.reason}</span> : null}
      {event.snapshotDigest ? (
        <span className={styles.listMeta}>快照摘要 {shortEditDigest(event.snapshotDigest)}</span>
      ) : null}
    </li>
  )
}

function OriginalFacts({ original }: { original: NonNullable<EditApprovalDetail['binding']['original']> }) {
  return (
    <div data-testid="edit-original-binding">
      <dt>{original.editorRevision !== undefined ? '工程版绑定' : '原片绑定'}</dt>
      <dd>
        {original.editorRevision !== undefined
          ? `工程第 ${original.editorRevision} 版 · 剪去 ${original.removedFrames} 帧`
          : '原片'}{' '}
        · {original.timeline.width}×{original.timeline.height} @ {original.timeline.fps}fps ·{' '}
        {original.editorRevision !== undefined ? '剪后' : '原片'}{' '}
        {editSecondsLabel(original.sampleRange.startSeconds)}–
        {editSecondsLabel(original.sampleRange.endSeconds)} · SHA {shortEditDigest(original.sha256)}
        {original.editorRevision !== undefined && (
          <details>
            <summary>核验工程修订</summary>
            <p>工程摘要：{original.editorDigest}</p>
            <p>字幕摘要：{original.subtitleDigest}</p>
            <p>已确认剪点：{original.cutPointIds.join('、')}</p>
          </details>
        )}
      </dd>
    </div>
  )
}
function BindingFacts({ detail }: { detail: EditApprovalDetail }) {
  const binding = detail.binding
  return (
    <dl className={styles.facts} data-testid="edit-binding-summary">
      <div>
        <dt>动画快照</dt>
        <dd>
          {binding.animationTitle} · {shortEditDigest(binding.animationSnapshotDigest)}
          <details>
            <summary>核验动画快照编号</summary>
            {binding.animationSnapshotId}
          </details>
        </dd>
      </div>
      <div>
        <dt>风格提案</dt>
        <dd>
          {binding.proposalTitle} · {editModeLabel(binding.proposalKind)} · 修订 v{binding.proposalRevision}
          <details>
            <summary>核验提案编号</summary>
            {binding.proposalId}
          </details>
        </dd>
      </div>
      <div>
        <dt>时间线</dt>
        <dd>
          {detail.timeline.width}×{detail.timeline.height} @ {detail.timeline.fps}fps ·{' '}
          {detail.timeline.frames} 帧 · {editSecondsLabel(detail.timeline.durationSeconds)} · 样片区间{' '}
          {editSecondsLabel(detail.sampleRange.startSeconds)}–
          {editSecondsLabel(detail.sampleRange.endSeconds)}
        </dd>
      </div>
      {binding.original && <OriginalFacts original={binding.original} />}
      <div>
        <dt>流程归属</dt>
        <dd>
          创建人 {detail.createdByUserId} · 最近更新人 {detail.updatedByUserId} ·{' '}
          {editTimestamp(detail.updatedAt)}
        </dd>
      </div>
    </dl>
  )
}

export function EditTracePanel({ detail }: { detail: EditApprovalDetail }) {
  return (
    <section className={styles.panel} data-testid="edit-trace-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>审核与追溯</p>
          <h2>确认记录与事件</h2>
        </div>
        <span className={styles.badge} data-testid="edit-trace-count">
          {detail.approvals.length} 条确认 · {detail.events.length} 条事件
        </span>
      </div>
      <BindingFacts detail={detail} />
      <h3>确认记录</h3>
      {detail.approvals.length === 0 ? (
        <p className={styles.note} data-testid="edit-approvals-empty">
          尚无确认记录。确认截图或样片后将记录审核人、版本、锁定快照摘要与渲染编号。
        </p>
      ) : (
        <ul className={styles.recordList}>
          {detail.approvals.map((record) => (
            <ApprovalRecordItem key={record.id} record={record} />
          ))}
        </ul>
      )}
      <h3>流程事件</h3>
      <ul className={styles.recordList}>
        {detail.events.map((event) => (
          <EventItem key={event.eventId} event={event} />
        ))}
      </ul>
    </section>
  )
}
