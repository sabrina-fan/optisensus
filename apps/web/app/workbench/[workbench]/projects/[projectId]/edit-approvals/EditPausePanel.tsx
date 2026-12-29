'use client'

import { useState } from 'react'
import {
  canResumeDetail,
  candidateFrameSelection,
  checkpointSummaryText,
  editStageLabel,
  pauseTargetOptions,
} from '../../../../../../lib/edit-approval-model.ts'
import type {
  EditApprovalDetail,
  EditApprovalStage,
  EditLayoutSlot,
  PauseEditApprovalInput,
} from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

type PauseChoice = Omit<PauseEditApprovalInput, 'version'>

function defaultTarget(stage: EditApprovalStage): EditApprovalStage {
  if (stage === 'screenshots') return 'sample'
  return 'final'
}

function defaultSlot(detail: EditApprovalDetail): EditLayoutSlot {
  const locked = detail.screenshotSnapshot?.layout?.slot
  if (locked) return locked
  const candidate = detail.candidates.find((entry) => entry.kind === 'layout')
  return candidate?.kind === 'layout' ? candidate.slot : 'A'
}

function defaultFrames(detail: EditApprovalDetail): number[] {
  const locked = detail.screenshotSnapshot?.frames
  if (locked && locked.length > 0) return locked.map((frame) => frame.index).sort((a, b) => a - b)
  return candidateFrameSelection(detail.candidates, detail.referenceFrames)
}

function toggleFrame(current: number[], index: number): number[] {
  if (current.includes(index)) return current.filter((entry) => entry !== index)
  if (current.length >= 3) return current
  return [...current, index]
}

function needsSelectionFor(detail: EditApprovalDetail, targetStage: EditApprovalStage): boolean {
  return detail.stage === 'screenshots' && targetStage !== 'screenshots'
}

function PauseTargetSelect({
  stage,
  value,
  disabled,
  onChange,
}: {
  stage: EditApprovalStage
  value: EditApprovalStage
  disabled: boolean
  onChange: (stage: EditApprovalStage) => void
}) {
  return (
    <label className={styles.field}>
      <span>恢复目标阶段</span>
      <select
        data-testid="edit-pause-target-select"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as EditApprovalStage)}
      >
        {pauseTargetOptions(stage).map((option) => (
          <option key={option} value={option}>
            {editStageLabel(option)}
          </option>
        ))}
      </select>
    </label>
  )
}

function PauseSlotSelect({
  slot,
  disabled,
  onChange,
}: {
  slot: EditLayoutSlot
  disabled: boolean
  onChange: (slot: EditLayoutSlot) => void
}) {
  return (
    <label className={styles.field}>
      <span>检查点锁定的排版方案</span>
      <select
        data-testid="edit-pause-slot-select"
        value={slot}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as EditLayoutSlot)}
      >
        {(['A', 'B', 'C'] as const).map((option) => (
          <option key={option} value={option}>
            排版 {option}
          </option>
        ))}
      </select>
    </label>
  )
}

function PauseFrameToggles({
  detail,
  selected,
  disabled,
  onToggle,
}: {
  detail: EditApprovalDetail
  selected: number[]
  disabled: boolean
  onToggle: (index: number) => void
}) {
  return (
    <div className={styles.stack} data-testid="edit-pause-frames">
      <span className={styles.hint}>选择恰好 3 个关键帧作为检查点（当前已选 {selected.length} 个）</span>
      <div className={styles.tags}>
        {detail.referenceFrames.map((frame) => (
          <label key={frame.id} className={styles.frameCheck}>
            <input
              type="checkbox"
              data-testid="edit-pause-frame-toggle"
              aria-label={`检查点关键帧 · 帧 ${frame.index + 1}`}
              data-index={String(frame.index)}
              checked={selected.includes(frame.index)}
              disabled={disabled || (!selected.includes(frame.index) && selected.length >= 3)}
              onChange={() => onToggle(frame.index)}
            />
            帧 {frame.index + 1}
          </label>
        ))}
      </div>
    </div>
  )
}

function PauseSelectionFields({
  detail,
  targetStage,
  slot,
  frames,
  disabled,
  onSlot,
  onToggleFrame,
}: {
  detail: EditApprovalDetail
  targetStage: EditApprovalStage
  slot: EditLayoutSlot
  frames: number[]
  disabled: boolean
  onSlot: (slot: EditLayoutSlot) => void
  onToggleFrame: (index: number) => void
}) {
  if (!needsSelectionFor(detail, targetStage)) {
    return <p className={styles.hint}>同一阶段检查点恢复时没有未完成步骤，不会重复渲染或计费。</p>
  }
  if (detail.screenshotMode === 'layouts') {
    return <PauseSlotSelect slot={slot} disabled={disabled} onChange={onSlot} />
  }
  return <PauseFrameToggles detail={detail} selected={frames} disabled={disabled} onToggle={onToggleFrame} />
}

function PausedView({
  detail,
  busy,
  canWrite,
  onResume,
}: {
  detail: EditApprovalDetail
  busy: string | null
  canWrite: boolean
  onResume: () => void
}) {
  const disabled = !canWrite || busy !== null || !canResumeDetail(detail)
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>暂停续作</p>
          <h2>任务已暂停</h2>
        </div>
        <span className={styles.badge}>检查点已保存</span>
      </div>
      <p className={styles.lockedLine} data-testid="edit-paused-banner">
        任务已暂停，请先继续执行，再提交新的确认或修改。{checkpointSummaryText(detail)}
      </p>
      <p className={styles.note}>
        恢复时从最近有效检查点继续，只重做未完成步骤；重复恢复不会重复渲染或计费。
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="edit-resume-button"
          disabled={disabled}
          onClick={onResume}
        >
          {busy === 'resume' ? '正在继续执行…' : '继续执行未完成步骤'}
        </button>
      </div>
    </>
  )
}

function usePauseChoice(detail: EditApprovalDetail, onPause: (choice: PauseChoice) => void) {
  const [targetStage, setTargetStage] = useState<EditApprovalStage>(() => defaultTarget(detail.stage))
  const [slot, setSlot] = useState<EditLayoutSlot>(() => defaultSlot(detail))
  const [frames, setFrames] = useState<number[]>(() => defaultFrames(detail))
  const needsSelection = needsSelectionFor(detail, targetStage)
  const framesReady = detail.screenshotMode !== 'reference' || frames.length === 3
  const selectionReady = !needsSelection || framesReady
  const toggle = (index: number) => setFrames((current) => toggleFrame(current, index))
  const submit = () => {
    if (!selectionReady) return
    const choice: PauseChoice = { targetStage }
    if (needsSelection && detail.screenshotMode === 'layouts') choice.slot = slot
    if (needsSelection && detail.screenshotMode === 'reference') {
      choice.frameIndices = [...frames].sort((left, right) => left - right)
    }
    onPause(choice)
  }
  return { targetStage, setTargetStage, slot, setSlot, frames, toggle, selectionReady, submit }
}

function ActivePauseForm({
  detail,
  busy,
  canWrite,
  onPause,
}: {
  detail: EditApprovalDetail
  busy: string | null
  canWrite: boolean
  onPause: (choice: PauseChoice) => void
}) {
  const form = usePauseChoice(detail, onPause)
  const disabled = !canWrite || busy !== null
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>暂停续作</p>
          <h2>保存有效检查点</h2>
        </div>
        <span className={styles.badge}>阶段 v{detail.version}</span>
      </div>
      <p className={styles.note}>审批前后都可暂停。保存当前有效检查点与目标阶段，恢复时只重做未完成步骤。</p>
      <div className={styles.fieldGrid}>
        <PauseTargetSelect
          stage={detail.stage}
          value={form.targetStage}
          disabled={disabled}
          onChange={form.setTargetStage}
        />
        <PauseSelectionFields
          detail={detail}
          targetStage={form.targetStage}
          slot={form.slot}
          frames={form.frames}
          disabled={disabled}
          onSlot={form.setSlot}
          onToggleFrame={form.toggle}
        />
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--ghost"
          data-testid="edit-pause-button"
          disabled={disabled || !form.selectionReady}
          onClick={form.submit}
        >
          {busy === 'pause' ? '正在保存检查点…' : '暂停任务并保存检查点'}
        </button>
      </div>
    </>
  )
}

export function EditPausePanel({
  detail,
  busy,
  canWrite,
  onPause,
  onResume,
}: {
  detail: EditApprovalDetail
  busy: string | null
  canWrite: boolean
  onPause: (choice: PauseChoice) => void
  onResume: () => void
}) {
  const paused = detail.paused === true
  if (!canWrite)
    return paused ? (
      <p className={styles.lockedLine} data-testid="edit-paused-banner">
        任务已暂停。{checkpointSummaryText(detail)}
      </p>
    ) : null
  return (
    <section
      key={`${detail.editId}:${detail.version}`}
      className={styles.panel}
      data-testid="edit-pause-panel"
      data-paused={String(paused)}
    >
      {paused ? (
        <PausedView detail={detail} busy={busy} canWrite={canWrite} onResume={onResume} />
      ) : (
        <ActivePauseForm detail={detail} busy={busy} canWrite={canWrite} onPause={onPause} />
      )}
    </section>
  )
}
