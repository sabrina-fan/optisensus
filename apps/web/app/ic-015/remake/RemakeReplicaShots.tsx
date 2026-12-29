'use client'

import { useState } from 'react'
import type { RemakePlanShot } from '../../../lib/remake-plan-types.ts'
import contentStyles from './RemakeContent.module.css'
import replicaStyles from './RemakeReplica.module.css'
import styles from './Remake.module.css'

const CAMERAS = ['follow', 'fixed', 'push', 'pull', 'left', 'right', 'up', 'down'] as const
const TRANSITIONS = ['cut', 'dissolve', 'fade', 'wipe', 'slide', 'zoom'] as const
const DIRECTIONS = ['left', 'right', 'up', 'down'] as const

function reviewBadgeMeta(shot: RemakePlanShot): { className: string; label: string } {
  if (shot.review.status === 'approved') {
    return {
      className: contentStyles.statusReady ?? '',
      label: `已复核 v${shot.review.confirmedVersion ?? ''}`,
    }
  }
  if (shot.review.status === 'flagged') {
    return { className: contentStyles.statusRejected ?? '', label: '已标记问题' }
  }
  return { className: contentStyles.statusPending ?? '', label: '待复核' }
}

function ShotHeader({ shot }: { shot: RemakePlanShot }) {
  const isReplaced = shot.replacement !== null
  const badge = reviewBadgeMeta(shot)
  return (
    <div className={contentStyles.frameHeader}>
      <strong>{`镜头 ${shot.index + 1} · [${shot.startFrame}, ${shot.endFrame}) · ${shot.frames} 帧`}</strong>
      <span
        className={isReplaced ? styles.lockBadge : styles.toolbarTag}
        data-testid={`replica-shot-source-badge-${shot.index}`}
      >
        {isReplaced ? `已替换：${shot.replacement!.versionId}` : `引用原版本：${shot.source.sourceVersionId}`}
      </span>
      <span className={badge.className} data-testid={`replica-shot-review-badge-${shot.index}`}>
        {badge.label}
      </span>
    </div>
  )
}

function SelectField({
  label,
  testId,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  testId?: string
  value: string
  options: readonly string[]
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <select
        className={styles.select}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
    </label>
  )
}

function NumberField({
  label,
  testId,
  value,
  max,
  disabled,
  onChange,
}: {
  label: string
  testId: string
  value: number
  max: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <input
        className={styles.input}
        data-testid={testId}
        type="number"
        min={0}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  )
}

function ShotControls({
  shot,
  disabled,
  onChange,
}: {
  shot: RemakePlanShot
  disabled: boolean
  onChange: (patch: Partial<RemakePlanShot>) => void
}) {
  return (
    <div className={styles.extractForm}>
      <SelectField
        label="运镜"
        testId={`replica-shot-camera-${shot.index}`}
        value={shot.camera}
        options={CAMERAS}
        disabled={disabled}
        onChange={(value) => onChange({ camera: value as RemakePlanShot['camera'] })}
      />
      <NumberField
        label="幅度(%)"
        testId={`replica-shot-amount-${shot.index}`}
        value={shot.amount}
        max={100}
        disabled={disabled}
        onChange={(amount) => onChange({ amount })}
      />
      <SelectField
        label="转场"
        testId={`replica-shot-transition-${shot.index}`}
        value={shot.transition}
        options={TRANSITIONS}
        disabled={disabled}
        onChange={(value) => onChange({ transition: value as RemakePlanShot['transition'] })}
      />
      <NumberField
        label="转场帧数"
        testId={`replica-shot-tframes-${shot.index}`}
        value={shot.transitionFrames}
        max={30}
        disabled={disabled}
        onChange={(transitionFrames) => onChange({ transitionFrames })}
      />
      <SelectField
        label="方向"
        value={shot.direction}
        options={DIRECTIONS}
        disabled={disabled}
        onChange={(value) => onChange({ direction: value as RemakePlanShot['direction'] })}
      />
    </div>
  )
}

function ShotReplaceAndSave({
  index,
  replaceDisabled,
  saveDisabled,
  onSave,
  onReplaceFile,
}: {
  index: number
  replaceDisabled: boolean
  saveDisabled: boolean
  onSave: () => void
  onReplaceFile: (file: File) => void
}) {
  return (
    <>
      <label className={styles.muted}>
        替换素材：
        <input
          type="file"
          accept="image/*,video/*"
          data-testid={`replica-shot-replace-input-${index}`}
          disabled={replaceDisabled}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) onReplaceFile(file)
          }}
        />
      </label>
      <button
        type="button"
        className={styles.button}
        data-testid={`replica-shot-save-${index}`}
        disabled={saveDisabled}
        onClick={onSave}
      >
        保存本镜修改
      </button>
    </>
  )
}

function ShotReviewControls({
  index,
  disabled,
  note,
  onNote,
  onReview,
}: {
  index: number
  disabled: boolean
  note: string
  onNote: (value: string) => void
  onReview: (status: 'pending' | 'approved' | 'flagged', note: string) => void
}) {
  return (
    <>
      <input
        className={styles.input}
        data-testid={`replica-shot-note-${index}`}
        aria-label={`镜头 ${index + 1} 复核备注`}
        placeholder="复核备注"
        value={note}
        disabled={disabled}
        onChange={(event) => onNote(event.target.value)}
      />
      <button
        type="button"
        className={styles.button}
        data-testid={`replica-shot-approve-${index}`}
        disabled={disabled}
        onClick={() => onReview('approved', note)}
      >
        复核通过
      </button>
      <button
        type="button"
        className={styles.button}
        data-testid={`replica-shot-flag-${index}`}
        disabled={disabled}
        onClick={() => onReview('flagged', note)}
      >
        标记问题
      </button>
    </>
  )
}

function ShotActions({
  shot,
  saveDisabled,
  replaceDisabled,
  reviewDisabled,
  note,
  onNote,
  onSave,
  onReplaceFile,
  onReview,
}: {
  shot: RemakePlanShot
  saveDisabled: boolean
  replaceDisabled: boolean
  reviewDisabled: boolean
  note: string
  onNote: (value: string) => void
  onSave: () => void
  onReplaceFile: (file: File) => void
  onReview: (status: 'pending' | 'approved' | 'flagged', note: string) => void
}) {
  return (
    <div className={replicaStyles.replicaRow}>
      <ShotReplaceAndSave
        index={shot.index}
        replaceDisabled={replaceDisabled}
        saveDisabled={saveDisabled}
        onSave={onSave}
        onReplaceFile={onReplaceFile}
      />
      <ShotReviewControls
        index={shot.index}
        disabled={reviewDisabled}
        note={note}
        onNote={onNote}
        onReview={onReview}
      />
    </div>
  )
}

function ShotOcrNote({ shot }: { shot: RemakePlanShot }) {
  if (shot.ocrText.length > 0) {
    return <p className={styles.muted}>{`OCR：${shot.ocrText.map((line) => line.text).join(' / ')}`}</p>
  }
  if (shot.ocrBlocked) return <p className={styles.errorText}>{`OCR 阻断：${shot.ocrBlocked}`}</p>
  return null
}

function ShotCard({
  shot,
  canWrite,
  busy,
  blockReplaceAndReview,
  onChange,
  onSave,
  onReplaceFile,
  onReview,
}: {
  shot: RemakePlanShot
  canWrite: boolean
  busy: string | null
  blockReplaceAndReview: boolean
  onChange: (patch: Partial<RemakePlanShot>) => void
  onSave: () => void
  onReplaceFile: (file: File) => void
  onReview: (status: 'pending' | 'approved' | 'flagged', note: string) => void
}) {
  const [note, setNote] = useState(shot.review.note ?? '')
  const disabled = !canWrite || busy !== null
  const replaceDisabled = disabled || blockReplaceAndReview
  return (
    <li
      className={contentStyles.frameItem}
      data-testid="replica-shot-item"
      data-shot-index={String(shot.index)}
      data-replaced={String(shot.replacement !== null)}
      data-source-version-id={shot.source.sourceVersionId}
      data-replacement-version-id={shot.replacement?.versionId ?? ''}
      data-review-status={shot.review.status}
    >
      <ShotHeader shot={shot} />
      <ShotControls shot={shot} disabled={disabled} onChange={onChange} />
      <ShotOcrNote shot={shot} />
      <ShotActions
        shot={shot}
        saveDisabled={disabled}
        replaceDisabled={replaceDisabled}
        reviewDisabled={replaceDisabled}
        note={note}
        onNote={setNote}
        onSave={onSave}
        onReplaceFile={onReplaceFile}
        onReview={onReview}
      />
    </li>
  )
}

export function RemakeReplicaShots({
  planId,
  shots,
  canWrite,
  busy,
  blockReplaceAndReview,
  onChange,
  onSave,
  onReplaceFile,
  onReview,
}: {
  planId: string
  shots: readonly RemakePlanShot[]
  canWrite: boolean
  busy: string | null
  blockReplaceAndReview: boolean
  onChange: (index: number, patch: Partial<RemakePlanShot>) => void
  onSave: (index: number) => void
  onReplaceFile: (index: number, file: File) => void
  onReview: (index: number, status: 'pending' | 'approved' | 'flagged', note: string) => void
}) {
  return (
    <div className={styles.extractBox}>
      <h3>逐镜分镜与素材替换</h3>
      <ul className={contentStyles.frameList}>
        {shots.map((shot) => (
          <ShotCard
            key={`${planId}-${shot.index}-${shot.review.confirmedVersion ?? 'p'}-${shot.replacement?.versionId ?? 'orig'}`}
            shot={shot}
            canWrite={canWrite}
            busy={busy}
            blockReplaceAndReview={blockReplaceAndReview}
            onChange={(patch) => onChange(shot.index, patch)}
            onSave={() => onSave(shot.index)}
            onReplaceFile={(file) => onReplaceFile(shot.index, file)}
            onReview={(status, note) => onReview(shot.index, status, note)}
          />
        ))}
      </ul>
    </div>
  )
}
