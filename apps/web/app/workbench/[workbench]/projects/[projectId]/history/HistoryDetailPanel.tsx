'use client'

import { useLayoutEffect, useRef } from 'react'
import {
  historyActiveReferenceCount,
  historyDigestShort,
  historyEntryStateLabel,
  historyOutputSummary,
  historyRestoreStateLabel,
  historyVersionLabel,
} from '../../../../../../lib/project-history-model.ts'
import type {
  ProjectHistoryDetail,
  ProjectHistoryReference,
} from '../../../../../../lib/project-history-types.ts'
import { HistoryText } from './HistoryText.tsx'
import styles from './history.module.css'

function ReferenceRow({
  reference,
  busy,
  canWrite,
  onRelease,
}: {
  reference: ProjectHistoryReference
  busy: string | null
  canWrite: boolean
  onRelease: (referenceId: string) => void
}) {
  return (
    <li
      className={styles.referenceRow}
      data-testid="history-reference-row"
      data-reference-id={reference.referenceId}
      data-state={reference.state}
      data-holder-id={reference.holderId}
    >
      <span>
        持有标识 <code>{reference.holderId}</code> · {reference.state === 'active' ? '有效引用' : '已释放'}
      </span>
      {canWrite && reference.state === 'active' ? (
        <button
          type="button"
          className="os-button os-button--ghost"
          data-testid="history-release-reference"
          data-reference-id={reference.referenceId}
          disabled={!canWrite || busy !== null}
          onClick={() => onRelease(reference.referenceId)}
        >
          释放引用
        </button>
      ) : null}
    </li>
  )
}

function ReferenceList({
  detail,
  busy,
  canWrite,
  onRelease,
}: {
  detail: ProjectHistoryDetail
  busy: string | null
  canWrite: boolean
  onRelease: (referenceId: string) => void
}) {
  if (detail.references.length === 0) {
    return (
      <p className={styles.note} data-testid="history-references-empty">
        暂无参考引用；成片到期清理时可直接释放对象持有。
      </p>
    )
  }
  return (
    <ul className={styles.referenceList} data-testid="history-reference-list">
      {detail.references.map((reference) => (
        <ReferenceRow
          key={reference.referenceId}
          reference={reference}
          busy={busy}
          canWrite={canWrite}
          onRelease={onRelease}
        />
      ))}
    </ul>
  )
}

function DetailFacts({ detail, now }: { detail: ProjectHistoryDetail; now: Date }) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>恢复状态</dt>
        <dd data-testid="history-detail-state">{historyRestoreStateLabel(detail, now)}</dd>
      </div>
      <div>
        <dt>成片信息</dt>
        <dd>{historyOutputSummary(detail)}</dd>
      </div>
      <div>
        <dt>原片摘要</dt>
        <dd title={detail.outputSha256}>{historyDigestShort(detail.outputSha256)}</dd>
      </div>
      <div>
        <dt>有效引用</dt>
        <dd data-testid="history-detail-reference-count">{historyActiveReferenceCount(detail.references)}</dd>
      </div>
    </dl>
  )
}

function ArchivedText({ textBase, detail }: { textBase: string | null; detail: ProjectHistoryDetail }) {
  return (
    <>
      {' '}
      {textBase && !detail.deleted && !detail.purged && (
        <HistoryText
          key={textBase + detail.historyId + detail.versionNo}
          base={textBase}
          historyId={detail.historyId}
          versionNo={detail.versionNo}
        />
      )}
    </>
  )
}
export function HistoryDetailPanel({
  textBase,
  detail,
  loading,
  open,
  now,
  busy,
  canWrite,
  onRelease,
}: {
  textBase: string | null
  detail: ProjectHistoryDetail | null
  open: boolean
  loading: boolean
  now: Date
  busy: string | null
  canWrite: boolean
  onRelease: (referenceId: string) => void
}) {
  const panel = useRef<HTMLElement>(null)
  // 请求期间让首次 Tab 落在稳定的详情区。关闭或移走焦点后，迟到的响应不能抢焦点。
  useLayoutEffect(() => {
    const region = panel.current
    if (!open || loading || !region || document.activeElement !== region) return
    region.querySelector<HTMLButtonElement>('button[data-testid=history-release-reference]:enabled')?.focus()
  }, [open, loading])

  return (
    <section
      ref={panel}
      className={styles.panel}
      data-testid="history-detail-panel"
      aria-busy={loading}
      tabIndex={open && loading ? 0 : -1}
    >
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>历史版本详情与引用</p>
          <h2>{detail ? historyVersionLabel(detail) : '选择历史版本查看引用'}</h2>
        </div>
        {detail ? <span className={styles.badge}>{historyEntryStateLabel(detail, now)}</span> : null}
      </div>
      {loading ? (
        <p className={styles.note} data-testid="history-detail-loading">
          正在加载历史版本详情与参考引用…
        </p>
      ) : detail ? (
        <>
          <DetailFacts detail={detail} now={now} />
          <ReferenceList detail={detail} busy={busy} canWrite={canWrite} onRelease={onRelease} />
          <ArchivedText textBase={textBase} detail={detail} />
        </>
      ) : (
        <p className={styles.note} data-testid="history-detail-empty">
          选择历史版本标题，查看来源流程、保留期与参考引用。{canWrite && '可释放不再使用的参考占用。'}
        </p>
      )}
    </section>
  )
}
