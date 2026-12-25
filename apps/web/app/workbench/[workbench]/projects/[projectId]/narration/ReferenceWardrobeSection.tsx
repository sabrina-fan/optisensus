'use client'

import {
  wardrobeStaleText,
  wardrobeStatusLabel,
  wardrobeUsageText,
} from '../../../../../../lib/jm-reference-form.ts'
import type {
  FirstSegmentWardrobe,
  ReferenceCropDraft,
  WardrobeExtraction,
  WardrobeExtractionResult,
  WardrobeUsage,
} from '../../../../../../lib/jm-reference-types.ts'
import { ReferenceCropFields } from './ReferenceCropFields.tsx'
import { extractionSummary, sourceSummary, wardrobeResultText } from './reference-panel-format.ts'
import type { ReferenceEditorState } from './use-reference-state.ts'
import styles from './narration.module.css'

type WardrobeSectionProps = {
  state: NonNullable<ReferenceEditorState['state']>
  reference: ReferenceEditorState
  disabled: boolean
  crop: ReferenceCropDraft
  onCropChange: (field: keyof ReferenceCropDraft, value: string) => void
  onExtract: () => void
}

function WardrobeHeader({ state }: { state: FirstSegmentWardrobe }) {
  return (
    <div className={styles.subHead}>
      <h4>首段上衣参考（同服装复用）</h4>
      <span
        className={state.ready ? styles.okBadge : styles.badge}
        data-testid="jm-wardrobe-status"
        data-ready={String(state.ready)}
        data-stale={String(state.stale)}
        data-reason={state.staleReason ?? ''}
      >
        {wardrobeStatusLabel(state)}
      </span>
    </div>
  )
}

function WardrobeMessages(props: { staleText: string | null; error: string | null }) {
  return (
    <>
      {props.staleText ? (
        <p className={styles.noticeError} data-testid="jm-wardrobe-stale">
          {props.staleText}
        </p>
      ) : null}
      {props.error ? (
        <p className={styles.noticeError} data-testid="jm-wardrobe-error">
          {props.error}
        </p>
      ) : null}
    </>
  )
}

function WardrobeActionButtons(props: {
  disabled: boolean
  hasSource: boolean
  hasExtraction: boolean
  onExtract: () => void
  onPreview: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="jm-wardrobe-extract"
        disabled={props.disabled || !props.hasSource}
        onClick={props.onExtract}
      >
        提取首段上衣参考
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="jm-wardrobe-preview"
        disabled={props.disabled || !props.hasExtraction}
        onClick={props.onPreview}
      >
        预览首段上衣参考
      </button>
    </div>
  )
}

function WardrobeResult({ result }: { result: WardrobeExtractionResult | null }) {
  if (!result) return null
  return (
    <p
      className={styles.selectedLine}
      data-testid="jm-wardrobe-last-result"
      data-cache-hit={String(result.cacheHit)}
      data-used={result.usedSegmentIndexes.join(',')}
      data-stale={result.staleSegmentIndexes.join(',')}
      data-unchanged={result.unchangedSegmentIndexes.join(',')}
      data-frozen={result.frozenAffectedIndexes.join(',')}
    >
      {wardrobeResultText(result)}
    </p>
  )
}

function WardrobeExtractionPanel(props: {
  extraction: WardrobeExtraction | null
  previewUrl: string | null
}) {
  const { extraction, previewUrl } = props
  return (
    <>
      {extraction ? (
        <p
          className={styles.metaText}
          data-testid="jm-wardrobe-extraction"
          data-version-id={extraction.platformVersionId}
          data-cache-key={extraction.cacheKey}
          data-crop-version={extraction.cropVersion}
        >
          {extractionSummary(extraction)}
        </p>
      ) : null}
      {extraction && previewUrl ? (
        <img
          className={styles.tailFrameImage}
          data-testid="jm-wardrobe-preview-image"
          src={previewUrl}
          alt="首段上衣参考预览"
        />
      ) : null}
    </>
  )
}

function WardrobeUsages({ usages }: { usages: WardrobeUsage[] }) {
  return (
    <ul className={styles.compactList} data-testid="jm-wardrobe-usages">
      {usages.map((usage) => (
        <li
          key={usage.index}
          data-testid={`jm-wardrobe-usage-${usage.index + 1}`}
          data-same-outfit={String(usage.sameOutfit)}
          data-uses-wardrobe={String(usage.usesFirstSegmentWardrobe)}
          data-stale={String(usage.stale)}
        >
          {wardrobeUsageText(usage)}
        </li>
      ))}
    </ul>
  )
}

export function WardrobeSection(props: WardrobeSectionProps) {
  const { state, reference, disabled, crop, onCropChange, onExtract } = props
  const wardrobeState = state.firstSegmentWardrobe
  const extraction = wardrobeState.extraction
  const staleText = wardrobeStaleText(wardrobeState)
  return (
    <div className={styles.promptSubCard} data-testid="jm-wardrobe-section">
      <WardrobeHeader state={wardrobeState} />
      <p className={styles.metaText} data-testid="jm-wardrobe-source">
        {sourceSummary(wardrobeState.source)}
      </p>
      <WardrobeMessages staleText={staleText} error={reference.wardrobeError} />
      <ReferenceCropFields
        testIdPrefix="jm-wardrobe"
        labelPrefix="上衣"
        crop={crop}
        disabled={disabled}
        onCropChange={onCropChange}
      />
      <WardrobeActionButtons
        disabled={disabled}
        hasSource={wardrobeState.source !== null}
        hasExtraction={extraction !== null}
        onExtract={onExtract}
        onPreview={reference.previewWardrobe}
      />
      <WardrobeResult result={reference.wardrobeLastResult} />
      <WardrobeExtractionPanel extraction={extraction} previewUrl={reference.wardrobePreviewUrl} />
      <WardrobeUsages usages={wardrobeState.usages} />
    </div>
  )
}
