'use client'

import { editModeLabel, editStageLabel, shortEditDigest } from '../../../../../../lib/edit-approval-model.ts'
import type {
  EditApprovalDetail,
  EditLayoutCandidate,
  EditLayoutSlot,
} from '../../../../../../lib/edit-approval-types.ts'
import { EditLayoutCandidates } from './EditLayoutCandidates.tsx'
import { EditReferenceFrames } from './EditReferenceFrames.tsx'
import styles from './edit-approval.module.css'

function CandidateHeader({ detail }: { detail: EditApprovalDetail }) {
  const interval = detail.binding.referenceInterval
  const title =
    detail.screenshotMode === 'layouts'
      ? `三套排版候选 · 第 ${detail.layoutRound + 1} 轮`
      : interval
        ? `参考片关键帧 · ${interval.startSeconds}–${interval.endSeconds} 秒`
        : '参考片关键帧'
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>画面候选 · {editStageLabel(detail.stage)}</p>
        <h2>{title}</h2>
        <p className={styles.note}>
          {detail.screenshotMode === 'layouts'
            ? detail.stage === 'screenshots'
              ? '下图为素材排版示意。确认前可进入「取帧批注与改片」，选择视觉模型和方案，生成排版预览。确认此画面后将生成样片。'
              : '下图为素材排版示意，实际效果请查看已生成的视频。'
            : '参考帧用于确认风格，样片使用绑定的动画素材和配方。'}
        </p>
      </div>
      <span className={styles.badge}>{editModeLabel(detail.screenshotMode)}</span>
    </div>
  )
}

function CandidatesBody({
  detail,
  busy,
  canWrite,
  onChooseLayout,
  onConfirmFrames,
}: {
  detail: EditApprovalDetail
  busy: string | null
  canWrite: boolean
  onChooseLayout: (slot: EditLayoutSlot) => void
  onConfirmFrames: (indices: number[]) => void
}) {
  if (detail.screenshotMode === 'layouts') {
    const layoutCandidates = detail.candidates.filter(
      (entry): entry is EditLayoutCandidate => entry.kind === 'layout',
    )
    return (
      <EditLayoutCandidates
        snapshotId={detail.animationSnapshotId}
        digest={detail.animationSnapshotDigest}
        candidates={layoutCandidates}
        lockedSlot={detail.screenshotSnapshot?.layout?.slot ?? null}
        stage={detail.stage}
        busy={busy}
        canWrite={canWrite}
        onChoose={onChooseLayout}
      />
    )
  }
  return (
    <EditReferenceFrames
      key={`${detail.editId}:${detail.version}`}
      detail={detail}
      busy={busy}
      canWrite={canWrite}
      onConfirm={onConfirmFrames}
    />
  )
}

function LockedSummary({ detail }: { detail: EditApprovalDetail }) {
  const snapshot = detail.screenshotSnapshot
  if (!snapshot) return null
  const locked =
    snapshot.mode === 'layouts'
      ? `排版 ${snapshot.layout?.slot ?? '—'} · ${snapshot.layout?.name ?? '—'}`
      : `关键帧 ${snapshot.frames.map((frame) => `#${frame.index + 1}`).join('、')}`
  return (
    <p className={styles.lockedLine} data-testid="edit-locked-summary" data-digest={snapshot.digest}>
      已锁定画面快照：{locked} · {editModeLabel(snapshot.mode)} · 摘要 {shortEditDigest(snapshot.digest)} ·
      确认版本 v{snapshot.approvedVersion}
    </p>
  )
}

export function EditCandidatesPanel({
  detail,
  busy,
  canWrite,
  onChooseLayout,
  onConfirmFrames,
}: {
  detail: EditApprovalDetail
  busy: string | null
  canWrite: boolean
  onChooseLayout: (slot: EditLayoutSlot) => void
  onConfirmFrames: (indices: number[]) => void
}) {
  return (
    <section
      className={styles.panel}
      data-testid="edit-candidates-panel"
      data-mode={detail.screenshotMode}
      data-stage={detail.stage}
    >
      <CandidateHeader detail={detail} />
      <LockedSummary detail={detail} />
      <CandidatesBody
        detail={detail}
        busy={busy}
        canWrite={canWrite}
        onChooseLayout={onChooseLayout}
        onConfirmFrames={onConfirmFrames}
      />
      <p className={styles.hint} data-testid="edit-candidate-progress">
        已查看 {detail.seenCount} 套候选 · 参考片关键帧共 {detail.referenceFrameCount} 张
      </p>
    </section>
  )
}
