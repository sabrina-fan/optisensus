'use client'

import { useMemo, useState } from 'react'
import {
  candidateFrameSelection,
  editModeLabel,
  editRationalSeconds,
  editSecondsLabel,
} from '../../../../../../lib/edit-approval-model.ts'
import type { EditApprovalDetail, EditFrameCandidate } from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

function toggleIndex(current: number[], index: number): number[] {
  if (current.includes(index)) return current.filter((entry) => entry !== index)
  if (current.length >= 3) return current
  return [...current, index]
}

function FrameMedia({ frame }: { frame: EditFrameCandidate }) {
  if (!frame.playback) return <div className={styles.framePlaceholder}>无播放授权</div>
  return (
    <img
      className={styles.frameImage}
      data-testid="edit-frame-image"
      src={frame.playback.url}
      alt={`帧 ${frame.index + 1} 关键帧`}
      width={frame.width}
      height={frame.height}
    />
  )
}

function FrameCheck({
  frame,
  checked,
  disabled,
  onToggle,
}: {
  frame: EditFrameCandidate
  checked: boolean
  disabled: boolean
  onToggle: ((index: number) => void) | undefined
}) {
  if (!onToggle) return null
  return (
    <label className={styles.frameCheck}>
      <input
        type="checkbox"
        data-testid="edit-frame-toggle"
        aria-label={`选择此关键帧 · 帧 ${frame.index + 1}`}
        data-index={String(frame.index)}
        checked={checked}
        disabled={disabled}
        onChange={() => onToggle(frame.index)}
      />
      选择此关键帧
    </label>
  )
}

function FrameMeta({
  frame,
  checked,
  disabled,
  onToggle,
}: {
  frame: EditFrameCandidate
  checked: boolean
  disabled: boolean
  onToggle: ((index: number) => void) | undefined
}) {
  return (
    <div className={styles.frameMeta}>
      <strong>
        帧 {frame.index + 1} · {editSecondsLabel(editRationalSeconds(frame.actualSeconds))}
      </strong>
      <span>
        区间 {frame.range.startSeconds}–{frame.range.endSeconds} 秒 · {frame.width}×{frame.height}
      </span>
      <FrameCheck frame={frame} checked={checked} disabled={disabled} onToggle={onToggle} />
    </div>
  )
}

function FrameCard({
  frame,
  candidate,
  checked,
  disabled,
  onToggle,
}: {
  frame: EditFrameCandidate
  candidate: boolean
  checked: boolean
  disabled: boolean
  onToggle: ((index: number) => void) | undefined
}) {
  return (
    <article
      className={checked ? styles.frameCardActive : styles.frameCard}
      data-testid={candidate ? 'edit-candidate' : 'edit-reference-frame'}
      data-kind="frame"
      data-index={String(frame.index)}
      data-version-id={frame.versionId}
      data-sha256={frame.sha256}
      data-candidate={String(candidate)}
      data-checked={String(checked)}
    >
      <FrameMedia frame={frame} />
      <FrameMeta frame={frame} checked={checked} disabled={disabled} onToggle={onToggle} />
    </article>
  )
}

function FrameGrid({
  frames,
  candidate,
  selected,
  disabled,
  onToggle,
}: {
  frames: EditFrameCandidate[]
  candidate: boolean
  selected: number[]
  disabled: boolean
  onToggle: ((index: number) => void) | undefined
}) {
  return (
    <div className={styles.framesGrid}>
      {frames.map((frame) => (
        <FrameCard
          key={frame.id}
          frame={frame}
          candidate={candidate}
          checked={selected.includes(frame.index)}
          disabled={disabled || (selected.length >= 3 && !selected.includes(frame.index))}
          onToggle={onToggle}
        />
      ))}
    </div>
  )
}

function ReferenceActions({
  busy,
  disabled,
  selectedCount,
  onConfirm,
}: {
  busy: string | null
  disabled: boolean
  selectedCount: number
  onConfirm: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="edit-confirm-screenshots"
        data-selected-count={String(selectedCount)}
        disabled={disabled || selectedCount !== 3}
        onClick={onConfirm}
      >
        {busy === 'screenshots' ? '正在生成样片…' : '确认 3 个关键帧并生成样片'}
      </button>
      <span className={styles.hint}>必须恰好确认 3 个不同关键帧，且全部来自当前分析区间。</span>
    </div>
  )
}

function ReferenceIntro({ detail, selectedCount }: { detail: EditApprovalDetail; selectedCount: number }) {
  return (
    <p className={styles.note}>
      {editModeLabel('reference')} · 样片区间 {detail.sampleRange.startSeconds}–
      {detail.sampleRange.endSeconds} 秒 · 请选择恰好 3 个不同关键帧（当前已选 {selectedCount} 个）。
    </p>
  )
}

export function EditReferenceFrames({
  detail,
  busy,
  canWrite,
  onConfirm,
}: {
  detail: EditApprovalDetail
  busy: string | null
  canWrite: boolean
  onConfirm: (indices: number[]) => void
}) {
  if (detail.referenceFrameCount === 5) {
    return <ReferenceGroup detail={detail} busy={busy} canWrite={canWrite} onConfirm={onConfirm} />
  }
  return <SelectableFrames detail={detail} busy={busy} canWrite={canWrite} onConfirm={onConfirm} />
}

type FrameProps = Parameters<typeof EditReferenceFrames>[0]

function ReferenceGroup({ detail, busy, canWrite, onConfirm }: FrameProps) {
  const frames =
    detail.screenshotSnapshot?.frames ??
    detail.candidates.filter((entry): entry is EditFrameCandidate => entry.kind === 'frame')
  const group = frames.map((frame) => frame.index)
  const disabled = !canWrite || busy !== null || detail.stage !== 'screenshots' || new Set(group).size !== 3
  return (
    <div className={styles.referenceFrames} data-testid="edit-reference-frames">
      <p className={styles.note}>
        {canWrite ? '同一方案的三张参考帧，整组确认。换组后请重新核对。' : '同一方案的三张参考帧。'}
      </p>
      <div className={styles.framesGrid}>
        {frames.map((frame) => (
          <article
            key={frame.id}
            className={styles.frameCard}
            data-testid="edit-candidate"
            data-index={frame.index}
          >
            <FrameMedia frame={detail.referenceFrames.find((item) => item.id === frame.id) ?? frame} />
            <strong>
              帧 {frame.index + 1} · {editSecondsLabel(editRationalSeconds(frame.actualSeconds))}
            </strong>
          </article>
        ))}
      </div>
      {canWrite && (
        <button
          type="button"
          className="os-button os-button--primary"
          disabled={disabled}
          data-testid="edit-confirm-screenshots"
          onClick={() => onConfirm(group)}
        >
          {busy === 'screenshots' ? '正在生成样片…' : '确认整组并生成样片'}
        </button>
      )}
    </div>
  )
}

function useFrameGroups(detail: EditApprovalDetail) {
  return useMemo(() => {
    const candidateIndices = new Set(
      detail.candidates
        .filter((entry) => entry.kind === 'frame')
        .map((entry) => (entry.kind === 'frame' ? entry.index : -1)),
    )
    const candidates = detail.referenceFrames.filter((frame) => candidateIndices.has(frame.index))
    const others = detail.referenceFrames.filter((frame) => !candidateIndices.has(frame.index))
    return { candidates, others }
  }, [detail.candidates, detail.referenceFrames])
}
function SelectableFrames({ detail, busy, canWrite, onConfirm }: FrameProps) {
  const [selected, setSelected] = useState<number[]>(
    () =>
      detail.screenshotSnapshot?.frames.map((frame) => frame.index) ??
      candidateFrameSelection(detail.candidates, detail.referenceFrames),
  )
  const { candidates, others } = useFrameGroups(detail)
  const disabled = !canWrite || busy !== null || detail.stage !== 'screenshots'
  const toggle = (index: number) => setSelected((current) => toggleIndex(current, index))
  const confirm = () => {
    if (selected.length !== 3) return
    onConfirm([...selected].sort((left, right) => left - right))
  }
  return (
    <div className={styles.referenceFrames} data-testid="edit-reference-frames">
      {canWrite && <ReferenceIntro detail={detail} selectedCount={selected.length} />}
      <FrameGrid
        frames={candidates}
        candidate
        selected={selected}
        disabled={disabled}
        onToggle={canWrite ? toggle : undefined}
      />
      {others.length > 0 ? (
        <>
          <p className={styles.hint}>其他同一区间关键帧</p>
          <FrameGrid
            frames={others}
            candidate={false}
            selected={selected}
            disabled={disabled}
            onToggle={canWrite ? toggle : undefined}
          />
        </>
      ) : null}
      <details className={styles.note}>
        <summary>核验关键帧版本</summary>
        {detail.referenceFrames.map((frame) => (
          <p key={frame.id}>
            帧 {frame.index + 1} · 版本编号：{frame.versionId} · 文件摘要（SHA-256）：{frame.sha256}
          </p>
        ))}
      </details>
      {canWrite && (
        <ReferenceActions
          busy={busy}
          disabled={disabled}
          selectedCount={selected.length}
          onConfirm={confirm}
        />
      )}
    </div>
  )
}
