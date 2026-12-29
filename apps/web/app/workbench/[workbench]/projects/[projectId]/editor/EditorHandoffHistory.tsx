'use client'

import {
  bookSummaryOf,
  deliverySourceKindLabel,
  formatByteSize,
  handoffRelationLabel,
  projectEditorHref,
} from '../../../../../../lib/editor-delivery-model.ts'
import type { HandoffView } from '../../../../../../lib/editor-delivery-types.ts'
import type { EditorDeliveryState } from './use-editor-delivery.ts'
import styles from './editor.module.css'
import delivery from './editor-delivery.module.css'

export function HandoffResultNotice({
  workspaceId,
  notice,
}: {
  workspaceId: string
  notice: NonNullable<EditorDeliveryState['handoff']['notice']>
}) {
  return (
    <div
      className={`os-form-message os-form-message--success form-success ${delivery.noticeRow}`}
      role="status"
      data-testid="editor-handoff-notice"
      data-reused={String(notice.reused)}
    >
      <span>{notice.message}</span>
      {notice.reused ? (
        <span className={styles.badge} data-testid="editor-handoff-reused">
          已复用
        </span>
      ) : null}
      <a
        className="os-button os-button--primary"
        href={projectEditorHref(workspaceId, notice.projectId)}
        data-testid="editor-handoff-open-target"
        data-project-id={notice.projectId}
      >
        打开交接工程「{notice.projectName}」
      </a>
    </div>
  )
}

function HandoffRowMeta({ handoff }: { handoff: HandoffView }) {
  return (
    <>
      <p className={styles.historyMeta}>
        来源版本 {handoff.sourceVersion} · {handoffRelationLabel(handoff.relation)} · 交接工程「
        {handoff.targetProjectName}」
      </p>
      {handoff.metadata.book ? (
        <p className={styles.historyMeta} data-testid="editor-handoff-book">
          {bookSummaryOf(handoff.metadata.book)}
        </p>
      ) : null}
      <details className={styles.historyMeta}>
        <summary>来源与文件核对</summary>
        来源 {handoff.sourceId} · 源素材 {handoff.sourceAsset.fileName} ·{' '}
        {formatByteSize(handoff.sourceAsset.byteSize)} · SHA-256 {handoff.sourceAsset.sha256.slice(0, 12)}…
      </details>
    </>
  )
}

function HandoffRow({ workspaceId, handoff }: { workspaceId: string; handoff: HandoffView }) {
  const showSourceLink = handoff.relation !== 'source' && handoff.sourceProjectId !== handoff.targetProjectId
  return (
    <li
      className={styles.historyItem}
      data-testid="editor-handoff-item"
      data-id={handoff.id}
      data-relation={handoff.relation}
      data-kind={handoff.sourceKind}
      data-source-id={handoff.sourceId}
      data-source-version={handoff.sourceVersion}
      data-target-project-id={handoff.targetProjectId}
    >
      <div className={delivery.historyContent}>
        <div className={styles.historyTop}>
          <strong>{handoff.sourceTitle}</strong>
          <span className={styles.badge}>{deliverySourceKindLabel(handoff.sourceKind)}</span>
        </div>
        <HandoffRowMeta handoff={handoff} />
        <div className={delivery.handoffLinks}>
          <a
            href={projectEditorHref(workspaceId, handoff.targetProjectId)}
            data-testid="editor-handoff-item-target-link"
            data-project-id={handoff.targetProjectId}
          >
            打开交接工程
          </a>
          {showSourceLink ? (
            <a
              href={projectEditorHref(workspaceId, handoff.sourceProjectId)}
              data-testid="editor-handoff-item-source-link"
              data-project-id={handoff.sourceProjectId}
            >
              打开来源工程
            </a>
          ) : null}
        </div>
      </div>
    </li>
  )
}

export function HandoffHistory({ workspaceId, state }: { workspaceId: string; state: EditorDeliveryState }) {
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <h3 className={delivery.listTitle}>交接工程记录</h3>
        <span className={styles.hint} data-testid="editor-handoff-count">
          共 {state.handoffs.length} 条
        </span>
      </div>
      {state.handoffLoadError ? (
        <div role="alert" data-testid="editor-handoff-load-error" data-code={state.handoffLoadError.code}>
          {state.handoffLoadError.message}
        </div>
      ) : null}
      {state.handoffs.length === 0 && !state.handoffLoadError ? (
        <p className={styles.emptyNote} data-testid="editor-handoff-empty">
          暂无交接记录；交接后可在此打开目标工程，原任务与修订保持可查。
        </p>
      ) : null}
      <ul className={styles.rows} data-testid="editor-handoff-history">
        {state.handoffs.map((handoff) => (
          <HandoffRow key={handoff.id} workspaceId={workspaceId} handoff={handoff} />
        ))}
      </ul>
    </div>
  )
}
