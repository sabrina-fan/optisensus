'use client'

import { useLayoutEffect, useRef, type ChangeEvent } from 'react'
import type {
  JmSegmentReviewSegmentView,
  JmSegmentReviewState,
  JmSegmentVersionView,
} from '../../../../../../lib/jm-review-types.ts'
import { CheckSummary } from './SegmentReviewChecks.tsx'
import { VersionHistory } from './SegmentReviewHistory.tsx'
import { STATE_LABELS, formatStamp } from './segment-review-format.ts'
import styles from './segment-review.module.css'

const REVIEW_BUTTON_LABELS: Record<JmSegmentReviewState, string> = {
  reviewing: '找回复核原单',
  passed: '本地初筛已通过',
  confirmed: '已试听确认',
  review: '重新语音复核',
  unreviewed: '开始语音复核',
}

const REVIEWING_LABEL = '正在复核…'

type UploadProgressView = { completed: number; total: number }
type PreviewView = { versionId: string; versionNumber: number | null; url: string }

export type SegmentCardProps = {
  segment: JmSegmentReviewSegmentView
  canWrite: boolean
  working: boolean
  modelsReady: boolean
  action: string | null
  uploadProgress: UploadProgressView | null
  preview: PreviewView | null
  confirmOpen: boolean
  onBindTail: (() => Promise<void>) | null
  onReview: () => void
  onUpload: (file: File) => void
  onOpenConfirm: () => void
  onCancelConfirm: () => void
  onConfirm: () => void
  onRestore: (versionId: string) => void
  onPreview: (versionId?: string) => void
}

type CardActionProps = {
  segment: JmSegmentReviewSegmentView
  card: SegmentCardProps
  reviewDisabled: boolean
  reviewLabel: string
  canConfirm: boolean
}

function stateClassName(state: JmSegmentReviewState): string | undefined {
  if (state === 'confirmed') return styles.stateConfirmed
  if (state === 'passed') return styles.statePassed
  if (state === 'review') return styles.stateReview
  return styles.stateNeutral
}

function reviewDisabledFor(
  segment: JmSegmentReviewSegmentView,
  canWrite: boolean,
  working: boolean,
  modelsReady: boolean,
): boolean {
  return (
    !canWrite ||
    working ||
    segment.recovery === 'foreign' ||
    segment.recovery === 'unverified' ||
    (!modelsReady && segment.recovery !== 'pending') ||
    segment.activeVersionId === null ||
    segment.state === 'passed' ||
    segment.state === 'confirmed'
  )
}

function canConfirmSegment(
  segment: JmSegmentReviewSegmentView,
  canWrite: boolean,
  working: boolean,
): boolean {
  return (
    canWrite &&
    !working &&
    segment.activeVersionId !== null &&
    segment.state !== 'confirmed' &&
    segment.state !== 'reviewing' &&
    segment.state !== 'unreviewed' &&
    (segment.latestReview !== null || segment.state === 'passed')
  )
}

function reviewLabelOf(segment: JmSegmentReviewSegmentView, action: string | null): string {
  if (action === `review-${segment.index}`) return REVIEWING_LABEL
  if (segment.recovery === 'pending') return '找回复核原单'
  if (segment.recovery === 'analysisRequired') return '提交语音分析'
  if (segment.recovery) return '原单待核对'
  return REVIEW_BUTTON_LABELS[segment.state]
}

function SegmentHeader({ segment }: { segment: JmSegmentReviewSegmentView }) {
  return (
    <header className={styles.segmentHead}>
      <div>
        <h3>第 {segment.index + 1} 段</h3>
        <p className={styles.metaText} data-testid={`segment-text-${segment.index}`}>
          参考台词：{segment.text || '（未填写参考台词）'}
        </p>
        {segment.openingActivitySeconds > 0 ? (
          <p className={styles.metaText} data-testid={`segment-opening-${segment.index}`}>
            片头动作豁免：开头 {segment.openingActivitySeconds} 秒内的静音不计入长静音。
          </p>
        ) : null}
      </div>
      <span
        className={stateClassName(segment.state)}
        data-testid={`segment-state-${segment.index}`}
        data-state={segment.state}
      >
        {segment.recovery ? '待核对' : STATE_LABELS[segment.state]}
      </span>
    </header>
  )
}

function NoVideoNotice({ index }: { index: number }) {
  return (
    <p className={styles.noticeBox} data-testid={`segment-no-video-${index}`}>
      尚未导入本段视频；请导入已生成的本段视频（无需再次扣费），原视频与历史版本会保留。
    </p>
  )
}

function ClipActions({ segment, card, reviewDisabled, reviewLabel, canConfirm }: CardActionProps) {
  return (
    <div className={styles.actionRow}>
      <button
        className={styles.primaryButton}
        type="button"
        data-testid={`segment-review-button-${segment.index}`}
        disabled={reviewDisabled}
        onClick={card.onReview}
      >
        {reviewLabel}
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`segment-confirm-button-${segment.index}`}
        disabled={!canConfirm}
        onClick={card.onOpenConfirm}
      >
        {segment.state === 'confirmed' ? '已试听确认' : '已试听，确认本段完整'}
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`segment-preview-button-${segment.index}`}
        disabled={card.working}
        onClick={() => card.onPreview()}
      >
        试听当前版本
      </button>
      {card.onBindTail && (
        <button
          type="button"
          className={styles.ghostButton}
          disabled={card.working || previewingHistory(card)}
          onClick={() => void card.onBindTail?.()}
        >
          {card.action === 'tail' ? '正在绑定并提取…' : '绑定当前首段并提取尾帧'}
        </button>
      )}
    </div>
  )
}

type ActiveClipProps = {
  segment: JmSegmentReviewSegmentView
  activeVersion: JmSegmentVersionView | undefined
  card: SegmentCardProps
  reviewDisabled: boolean
  reviewLabel: string
  canConfirm: boolean
}

const recoveryHints = {
  pending: '复核结果待核对。找回只查询原单，不会新开语音任务。',
  analysisRequired: '转写已完成。继续分析可能产生费用，点击后才会提交。',
  foreign: '请由发起复核的账号找回原单。',
  unverified: '无法核实历史复核原单，已停止提交，请人工核对。',
}

function previewingHistory(card: SegmentCardProps): boolean {
  return card.preview !== null && card.preview.versionId !== card.segment.activeVersionId
}

function confirmationHint(card: SegmentCardProps): string {
  return previewingHistory(card)
    ? '正在试听历史版本，请先试听当前版本再确认。'
    : '复核通过或需要试听时，可试听当前片段后点击“已试听，确认本段完整”；确认只绑定当前版本，不会扣积分。'
}

function ActiveClipBlock({
  segment,
  activeVersion,
  card,
  reviewDisabled,
  reviewLabel,
  canConfirm,
}: ActiveClipProps) {
  return (
    <>
      <p className={styles.versionLine} data-testid={`segment-active-version-${segment.index}`}>
        当前版本 v{segment.versionNumber} · {activeVersion?.fileName ?? '片段视频'} ·{' '}
        {activeVersion?.byteSize ?? 0} 字节 · SHA-256 {activeVersion?.sha256 ?? ''}
      </p>
      {segment.recovery && (
        <p className={styles.noticeBox} data-testid={`segment-recovery-${segment.index}`}>
          {recoveryHints[segment.recovery]}
        </p>
      )}
      <ClipActions
        segment={segment}
        card={card}
        reviewDisabled={reviewDisabled}
        reviewLabel={reviewLabel}
        canConfirm={canConfirm}
      />
      {!card.canWrite || segment.recovery ? null : (
        <p className={styles.metaText} data-testid={`segment-confirm-hint-${segment.index}`}>
          {confirmationHint(card)}
        </p>
      )}
    </>
  )
}

function ConfirmDialog({
  segment,
  working,
  onConfirm,
  onCancel,
}: {
  segment: JmSegmentReviewSegmentView
  working: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const { index } = segment
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current
    if (!node) return
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.confirmDialog}
      data-version-id={segment.activeVersionId}
      onCancel={(event) => {
        event.preventDefault()
        if (!working) onCancel()
      }}
      aria-label={`确认第${index + 1}段`}
      data-testid={`segment-confirm-dialog-${index}`}
    >
      <strong>
        第{index + 1}段 · 试听版本 v{segment.versionNumber}
      </strong>
      <p>
        请确认已试听本段：台词全部说完，没有明显长停顿，结尾没有截断。确认后才会允许继续生成或合成；此操作不会扣积分。
      </p>
      <div className={styles.actionRow}>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid={`segment-confirm-cancel-${index}`}
          disabled={working}
          onClick={onCancel}
        >
          取消
        </button>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid={`segment-confirm-submit-${index}`}
          disabled={working}
          onClick={onConfirm}
        >
          确认记录
        </button>
      </div>
    </dialog>
  )
}

function ConfirmedLine({ segment }: { segment: JmSegmentReviewSegmentView }) {
  if (!segment.confirmation) return null
  const manualPart = segment.check?.manualConfirmedAt
    ? ` · 确认记录 ${formatStamp(segment.check.manualConfirmedAt)}`
    : ''
  return (
    <p className={styles.confirmLine} data-testid={`segment-confirmed-${segment.index}`}>
      已人工试听确认：绑定当前版本 v{segment.versionNumber}（{formatStamp(segment.confirmation.confirmedAt)}）
      {manualPart}
    </p>
  )
}

function PreviewBox({ index, preview }: { index: number; preview: PreviewView }) {
  return (
    <div
      className={styles.previewBox}
      data-testid={`segment-preview-player-${index}`}
      data-version-id={preview.versionId}
    >
      <p className={styles.metaText}>
        试听片段{preview.versionNumber ? ` v${preview.versionNumber}` : ''}
        （读取授权仅用于本段试听）
      </p>
      <video className={styles.video} controls preload="metadata" src={preview.url} />
    </div>
  )
}

function chooseSegmentFile(event: ChangeEvent<HTMLInputElement>, onUpload: (file: File) => void): void {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (file) onUpload(file)
}

function UploadProgressNote({ index, progress }: { index: number; progress: UploadProgressView }) {
  return (
    <p className={styles.metaText} data-testid={`segment-upload-progress-${index}`}>
      正在上传第 {index + 1} 段视频：{progress.completed} / {progress.total > 0 ? progress.total : '…'} 片
    </p>
  )
}

function UploadField({ segment, card }: { segment: JmSegmentReviewSegmentView; card: SegmentCardProps }) {
  const uploadDisabled = !card.canWrite || card.working
  return (
    <>
      <label className={styles.uploadField}>
        <span>
          {segment.activeVersionId === null ? '导入本段视频（无需再次扣费）' : '替换本段视频（无需再次扣费）'}
        </span>
        <input
          className={styles.fileInput}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/*"
          aria-label={`导入第${segment.index + 1}段视频`}
          data-testid={`segment-file-input-${segment.index}`}
          disabled={uploadDisabled}
          onChange={(event) => chooseSegmentFile(event, card.onUpload)}
        />
      </label>
      {card.uploadProgress ? (
        <UploadProgressNote index={segment.index} progress={card.uploadProgress} />
      ) : null}
      {card.canWrite && segment.activeVersionId !== null ? (
        <p className={styles.metaText} data-testid={`segment-replace-hint-${segment.index}`}>
          损坏或无法解码的替换不会改变当前版本与人工确认；有效换片只重置本段确认，需重新复核确认。
        </p>
      ) : null}
    </>
  )
}

export function SegmentCard(props: SegmentCardProps) {
  const { segment, canWrite, working } = props
  const activeVersion = segment.versions.find((version) => version.versionId === segment.activeVersionId)
  const reviewDisabled = reviewDisabledFor(segment, canWrite, working, props.modelsReady)
  const reviewLabel = reviewLabelOf(segment, props.action)
  const canConfirm = canConfirmSegment(segment, canWrite, working) && !previewingHistory(props)
  return (
    <article
      className={styles.segmentCard}
      data-testid={`segment-card-${segment.index}`}
      data-state={segment.state}
      data-active-version-id={segment.activeVersionId ?? ''}
      data-version-number={segment.versionNumber ?? ''}
      data-opening-activity-seconds={segment.openingActivitySeconds}
    >
      <SegmentHeader segment={segment} />
      {segment.activeVersionId === null ? (
        <NoVideoNotice index={segment.index} />
      ) : (
        <ActiveClipBlock
          segment={segment}
          activeVersion={activeVersion}
          card={props}
          reviewDisabled={reviewDisabled}
          reviewLabel={reviewLabel}
          canConfirm={canConfirm}
        />
      )}
      {props.confirmOpen ? (
        <ConfirmDialog
          segment={segment}
          working={working}
          onConfirm={props.onConfirm}
          onCancel={props.onCancelConfirm}
        />
      ) : null}
      <CheckSummary index={segment.index} check={segment.check} />
      <ConfirmedLine segment={segment} />
      {props.preview ? <PreviewBox index={segment.index} preview={props.preview} /> : null}
      <UploadField segment={segment} card={props} />
      <VersionHistory
        segment={segment}
        canWrite={canWrite}
        working={working}
        previewVersionId={props.preview?.versionId ?? null}
        onPreview={(versionId) => props.onPreview(versionId)}
        onRestore={(versionId) => props.onRestore(versionId)}
      />
    </article>
  )
}
