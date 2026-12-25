'use client'

import type { EditLayoutCandidate, EditLayoutSlot } from '../../../../../../lib/edit-approval-types.ts'
import styles from './edit-approval.module.css'

function LayoutSwatches({ palette }: { palette: string[] }) {
  return (
    <div className={styles.swatches} aria-hidden="true">
      {palette.map((color) => (
        <span key={color} className={styles.swatch} style={{ backgroundColor: color }} />
      ))}
    </div>
  )
}

function LayoutFacts({ candidate }: { candidate: EditLayoutCandidate }) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>排版键</dt>
        <dd>
          {candidate.layoutKey} · {candidate.family} · 变体 {candidate.variant + 1}
        </dd>
      </div>
      <div>
        <dt>字体</dt>
        <dd>{candidate.typography}</dd>
      </div>
      <div>
        <dt>动效</dt>
        <dd>{candidate.motionNotes.join('；')}</dd>
      </div>
    </dl>
  )
}

function LayoutCard({
  candidate,
  locked,
  disabled,
  onChoose,
}: {
  candidate: EditLayoutCandidate
  locked: boolean
  disabled: boolean
  onChoose: (slot: EditLayoutSlot) => void
}) {
  return (
    <article
      className={locked ? styles.candidateCardActive : styles.candidateCard}
      data-testid="edit-candidate"
      data-kind="layout"
      data-slot={candidate.slot}
      data-layout-key={candidate.layoutKey}
      data-candidate-id={candidate.id}
      data-locked={String(locked)}
    >
      <div className={styles.candidateHead}>
        <span className={styles.slotBadge}>{candidate.slot}</span>
        {locked ? (
          <span className={styles.tagActive} data-testid="edit-candidate-locked">
            已锁定
          </span>
        ) : null}
      </div>
      <LayoutSwatches palette={candidate.palette} />
      <div>
        <h3>{candidate.name}</h3>
        <p className={styles.note}>{candidate.description}</p>
      </div>
      <LayoutFacts candidate={candidate} />
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="edit-select-layout"
        data-slot={candidate.slot}
        data-layout-key={candidate.layoutKey}
        disabled={disabled}
        onClick={() => onChoose(candidate.slot)}
      >
        {locked ? '重新确认并生成新样片' : '确认此画面并生成样片'}
      </button>
    </article>
  )
}

export function EditLayoutCandidates({
  candidates,
  lockedSlot,
  stage,
  busy,
  canWrite,
  onChoose,
}: {
  candidates: EditLayoutCandidate[]
  lockedSlot: EditLayoutSlot | null
  stage: string
  busy: string | null
  canWrite: boolean
  onChoose: (slot: EditLayoutSlot) => void
}) {
  const disabled = !canWrite || busy !== null || stage !== 'screenshots'
  return (
    <div className={styles.candidateGrid}>
      {candidates.map((candidate) => (
        <LayoutCard
          key={candidate.id}
          candidate={candidate}
          locked={lockedSlot === candidate.slot}
          disabled={disabled}
          onChoose={onChoose}
        />
      ))}
    </div>
  )
}
