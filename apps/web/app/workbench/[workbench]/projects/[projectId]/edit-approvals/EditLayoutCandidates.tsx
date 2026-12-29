'use client'
import { ReloadReview } from '../reference-proposals/ReloadReview.tsx'

import { usePreview, type Preview } from './SnapshotInputs.tsx'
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
        <dt>字体建议</dt>
        <dd>{candidate.typography}</dd>
      </div>
      <div>
        <dt>动效建议</dt>
        <dd>{candidate.motionNotes.join('；')}</dd>
      </div>
    </dl>
  )
}

function boxStyle([left, top, width, height]: number[]) {
  return { left: left + '%', top: top + '%', width: width + '%', height: height + '%' }
}

function previewStyles(candidate: EditLayoutCandidate, aspectRatio: number) {
  const [background, foreground, accent = foreground] = candidate.palette
  if (!candidate.boxes) return null
  return {
    stage: { backgroundColor: background, color: foreground, aspectRatio },
    image: boxStyle(candidate.boxes.image),
    title: {
      ...boxStyle(candidate.boxes.title),
      backgroundColor: candidate.layoutKey === 'stage-dark' ? background + 'cc' : undefined,
    },
    bar: { backgroundColor: accent },
  }
}

function LayoutPreview({ candidate, preview }: { candidate: EditLayoutCandidate; preview: Preview }) {
  const stylesForPreview = previewStyles(candidate, preview.aspectRatio)
  if (!stylesForPreview) return null
  return (
    <div
      className={styles.layoutPreview}
      data-testid="edit-layout-preview"
      data-layout={candidate.layoutKey}
      data-round={candidate.variant}
      style={stylesForPreview.stage}
    >
      <img src={preview.url} alt={preview.title} style={stylesForPreview.image} />
      <strong style={stylesForPreview.title}>{preview.title}</strong>
      <span style={stylesForPreview.bar} />
    </div>
  )
}

function LayoutCard({
  preview,
  candidate,
  locked,
  disabled,
  onChoose,
}: {
  preview: Preview | null
  candidate: EditLayoutCandidate
  locked: boolean
  disabled: boolean
  onChoose: ((slot: EditLayoutSlot) => void) | undefined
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
        <h3>
          {candidate.slot}　{candidate.name}
        </h3>
        <LayoutSwatches palette={candidate.palette} />
        {locked ? (
          <span className={styles.tagActive} data-testid="edit-candidate-locked">
            已锁定
          </span>
        ) : null}
      </div>
      {preview && candidate.boxes ? (
        <LayoutPreview candidate={candidate} preview={preview} />
      ) : (
        <p className={styles.hint}>暂无画面</p>
      )}
      {onChoose && (
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="edit-select-layout"
          data-slot={candidate.slot}
          data-layout-key={candidate.layoutKey}
          disabled={disabled || !preview || !candidate.boxes}
          onClick={() => onChoose(candidate.slot)}
        >
          {locked ? '重新确认并生成新样片' : '确认此画面并生成样片'}
        </button>
      )}
      <details className={styles.note}>
        <summary>排版参数</summary>
        {candidate.description}
        <LayoutFacts candidate={candidate} />
      </details>
    </article>
  )
}

export function EditLayoutCandidates({
  snapshotId,
  digest,
  candidates,
  lockedSlot,
  stage,
  busy,
  canWrite,
  onChoose,
}: {
  snapshotId: string
  digest: string
  candidates: EditLayoutCandidate[]
  lockedSlot: EditLayoutSlot | null
  stage: string
  busy: string | null
  canWrite: boolean
  onChoose: (slot: EditLayoutSlot) => void
}) {
  const preview = usePreview(snapshotId, digest)
  const disabled = !canWrite || busy !== null || stage !== 'screenshots'
  return (
    <>
      {preview === false && (
        <p className={styles.warning} role="status">
          素材预览暂不可用，请检查授权。
          <ReloadReview />
        </p>
      )}
      <div className={styles.candidateGrid}>
        {candidates.map((candidate) => (
          <LayoutCard
            key={candidate.id}
            preview={preview || null}
            candidate={candidate}
            locked={lockedSlot === candidate.slot}
            disabled={disabled}
            onChoose={canWrite ? onChoose : undefined}
          />
        ))}
      </div>
    </>
  )
}
