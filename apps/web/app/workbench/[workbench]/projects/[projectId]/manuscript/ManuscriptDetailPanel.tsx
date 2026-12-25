'use client'

import { MODE_LABELS } from '../../../../../../lib/manuscript-model.ts'
import type {
  ManuscriptPlanSegment,
  ManuscriptRevisionDetail,
} from '../../../../../../lib/manuscript-types.ts'
import type { ManuscriptWorkspaceState } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

function secondsText(seconds: number): string {
  return `${Math.round(seconds * 1000) / 1000}s`
}

function planSegmentText(segment: ManuscriptPlanSegment): string {
  const range = `第 ${segment.fromFrame}–${segment.toFrame} 帧（${secondsText(segment.startSeconds)}–${secondsText(segment.endSeconds)}）`
  if (segment.kind === 'source') return `原片 · ${range}`
  return `插图「${segment.label}」· ${segment.asset.name} · ${range}`
}

function DetailPlan({ detail }: { detail: ManuscriptRevisionDetail }) {
  return (
    <div className={styles.subBlock}>
      <h3>帧顺序计划</h3>
      <ol className={styles.previewList} data-testid="manuscript-detail-plan">
        {detail.plan.segments.map((segment, index) => (
          <li
            key={`${index}-${segment.kind}-${segment.fromFrame}`}
            className={segment.kind === 'insertion' ? styles.segmentInsertion : styles.segment}
            data-testid="manuscript-plan-segment"
            data-kind={segment.kind}
            data-from-frame={segment.fromFrame}
            data-to-frame={segment.toFrame}
            {...(segment.kind === 'insertion'
              ? {
                  'data-asset-id': segment.asset.assetId,
                  'data-label': segment.label,
                }
              : {})}
          >
            {planSegmentText(segment)}
          </li>
        ))}
      </ol>
    </div>
  )
}

function DetailInsertions({ detail }: { detail: ManuscriptRevisionDetail }) {
  const { insertions } = detail.snapshot
  if (insertions.length === 0) {
    return (
      <p className={styles.note} data-testid="manuscript-detail-insertions-empty">
        本修订未添加定时插图。
      </p>
    )
  }
  return (
    <ul className={styles.plainList} data-testid="manuscript-detail-insertions">
      {insertions.map((insertion) => (
        <li
          key={insertion.id}
          data-testid="manuscript-detail-insertion"
          data-start-frame={insertion.startFrame}
          data-end-frame={insertion.endFrame}
          data-asset-id={insertion.asset.assetId}
          data-label={insertion.label}
        >
          {insertion.label} · {insertion.asset.name} · 第 {insertion.startFrame}–{insertion.endFrame} 帧 ·
          时长 {insertion.durationSeconds}s
        </li>
      ))}
    </ul>
  )
}

function DetailCues({ detail }: { detail: ManuscriptRevisionDetail }) {
  return (
    <ul className={styles.plainList} data-testid="manuscript-detail-cues">
      {detail.snapshot.cues.map((cue) => (
        <li
          key={cue.id}
          data-testid="manuscript-detail-cue"
          data-cue-id={cue.id}
          data-corrected={String(cue.corrected)}
          data-edited={String(cue.edited)}
        >
          <strong>{cue.text}</strong>
          <span className={styles.cueMeta}>
            {' '}
            · 匹配：{cue.autoText} · 听到：{cue.heardText}
            {cue.corrected ? ' · 自动校正' : ''}
            {cue.edited ? ' · 人工修订' : ''}
          </span>
        </li>
      ))}
    </ul>
  )
}

function DetailPunctuation({ detail }: { detail: ManuscriptRevisionDetail }) {
  const { issues, clean } = detail.snapshot.punctuation
  if (clean) {
    return (
      <p className={styles.okNote} data-testid="manuscript-detail-punctuation-clean">
        本修订中文标点核对通过。
      </p>
    )
  }
  return (
    <ul className={styles.issueList} data-testid="manuscript-detail-punctuation">
      {issues.map((issue) => (
        <li
          key={`${issue.index}-${issue.kind}`}
          className={styles.issueItem}
          data-testid="manuscript-detail-punctuation-issue"
          data-kind={issue.kind}
          data-index={issue.index}
        >
          {issue.message}
        </li>
      ))}
    </ul>
  )
}

function DetailParagraphs({ detail }: { detail: ManuscriptRevisionDetail }) {
  return (
    <ol className={styles.paragraphList} data-testid="manuscript-detail-paragraph-list">
      {detail.snapshot.source.paragraphs.map((paragraph, index) => (
        <li key={`${index}-${paragraph}`} data-testid="manuscript-detail-paragraph" data-index={index}>
          <span className={styles.paragraphIndex}>第 {index + 1} 段</span>
          <span>{paragraph}</span>
        </li>
      ))}
    </ol>
  )
}

function DetailHeader({
  detail,
  isLatest,
  busy,
  onViewLatest,
}: {
  detail: ManuscriptRevisionDetail
  isLatest: boolean
  busy: boolean
  onViewLatest: () => void
}) {
  const { summary, snapshot } = detail
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>保存结果</p>
          <h2 data-testid="manuscript-detail-title">
            修订 {detail.revision} · {summary.description}
          </h2>
          <p className={styles.note} data-testid="manuscript-detail-source">
            {snapshot.source.fileName} · {snapshot.source.charCount} 字 · {snapshot.source.paragraphs.length}{' '}
            段 · {MODE_LABELS[summary.mode]} · 相似度 {(summary.similarity * 100).toFixed(1)}% · 字幕{' '}
            {summary.cueCount} 条 · 校订 {summary.correctedCount} 条 · 人工修订 {summary.editedCount} 条 ·
            标点问题 {summary.punctuationIssueCount} 处
          </p>
        </div>
        {!isLatest ? (
          <button
            type="button"
            className="os-button os-button--ghost"
            disabled={busy}
            data-testid="manuscript-view-latest"
            onClick={onViewLatest}
          >
            查看最新修订
          </button>
        ) : null}
      </div>
      <h3>原稿段落</h3>
      <DetailParagraphs detail={detail} />
      <h3>中文标点核对</h3>
      <DetailPunctuation detail={detail} />
      <h3>最终字幕</h3>
      <DetailCues detail={detail} />
      <h3>定时插图</h3>
      <DetailInsertions detail={detail} />
      <DetailPlan detail={detail} />
    </>
  )
}

export function ManuscriptDetailPanel({ state }: { state: ManuscriptWorkspaceState }) {
  const viewed = state.documents.viewDetail ?? state.documents.manuscript?.active ?? null
  if (!viewed) return null
  const isLatest = viewed.revision === (state.documents.manuscript?.currentRevision ?? null)
  return (
    <section className={styles.panel} data-testid="manuscript-detail" data-revision={viewed.revision}>
      <DetailHeader
        detail={viewed}
        isLatest={isLatest}
        busy={state.busy || state.documents.viewBusy}
        onViewLatest={state.documents.viewLatest}
      />
    </section>
  )
}
