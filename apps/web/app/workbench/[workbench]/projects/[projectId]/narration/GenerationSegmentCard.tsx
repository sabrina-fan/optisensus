'use client'

import type {
  JmGenerationArtifact,
  JmGenerationAttempt,
  JmGenerationAttemptStatus,
  JmGenerationContinuity,
} from '../../../../../../lib/jm-generation-types.ts'
import {
  artifactSummaryOf,
  attemptMetaOf,
  continuitySummaryOf,
  generationDurationOf,
  generationModeLabel,
  generationPlanLabel,
  generationResolutionForPlan,
  generationStatusLabel,
  providerSummaryOf,
  referencesSummaryOf,
  referencesTraceOf,
} from '../../../../../../lib/jm-generation-format.ts'
import { useReceiptTarget } from './StudioTool.tsx'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import {
  SegmentActions,
  SegmentRemakePreview,
  UncertainHint,
  type SegmentActionState,
} from './GenerationSegmentActions.tsx'
import { useSegmentPrice } from './GenerationPricing.tsx'
import styles from './narration.module.css'
import type { NarrationGenerationState } from './use-narration-generation.ts'

const ACTIVE_STATUSES: readonly JmGenerationAttemptStatus[] = [
  'submitting',
  'pending',
  'running',
  'uncertain',
]

type SegmentCardProps = {
  task: JmTask
  position: number
  segmentIndex: number
  segmentText: string
  data: NonNullable<NarrationGenerationState['data']>
  generation: NarrationGenerationState
  canWrite: boolean
  working: boolean
}

type SegmentCardState = SegmentActionState & {
  attempts: JmGenerationAttempt[]
  artifact: JmGenerationArtifact | null
}

function attemptBadgeClass(attempt: JmGenerationAttempt | null): string | undefined {
  if (!attempt) return styles.badge
  if (attempt.status === 'succeeded') return styles.okBadge
  if (attempt.status === 'submitting' || attempt.status === 'pending' || attempt.status === 'running') {
    return styles.badge
  }
  return styles.dangerBadge
}

function SegmentHistory({
  segmentIndex,
  attempts,
}: {
  segmentIndex: number
  attempts: JmGenerationAttempt[]
}) {
  if (attempts.length === 0) return null
  return (
    <ol className={styles.compactList} data-testid={`narration-generation-history-${segmentIndex}`}>
      {attempts.map((attempt) => (
        <li
          key={attempt.attemptId}
          data-testid={`narration-generation-attempt-${attempt.attemptId}`}
          data-attempt-id={attempt.attemptId}
          data-status={attempt.status}
          data-mode={attempt.mode}
          data-segment-index={attempt.segmentIndex}
          data-resolution={attempt.resolution}
          data-version-number={attempt.versionNumber === null ? '' : String(attempt.versionNumber)}
          data-version-id={attempt.versionId ?? ''}
          data-provider-request-id={attempt.providerRequestId ?? ''}
          data-invocation-id={attempt.invocationId ?? ''}
        >
          {`v${attempt.versionNumber ?? '—'} · ${generationModeLabel(attempt.mode)} · ${generationStatusLabel(attempt.status)} · ${attempt.providerRequestId ?? attempt.invocationId ?? '无供应商任务号'} · ${attempt.resolution}${attempt.errorCode ? ` · ${attempt.errorCode}` : ''}`}
        </li>
      ))}
    </ol>
  )
}

function cardState(props: SegmentCardProps): SegmentCardState {
  const attempts = props.data.attempts.filter((attempt) => attempt.segmentIndex === props.segmentIndex)
  const latest = attempts.at(-1) ?? null
  const lastSucceeded =
    [...attempts].reverse().find((attempt) => attempt.status === 'succeeded' && attempt.versionId !== null) ??
    null
  const hasVersion = lastSucceeded !== null
  const canRefresh = latest !== null && ACTIVE_STATUSES.includes(latest.status)
  const blocked =
    props.working || !props.canWrite || props.data.stopped || props.data.activeAttemptId !== null
  return {
    attempts,
    latest,
    lastSucceeded,
    hasVersion,
    canRefresh,
    blocked,
    artifact: latest?.artifact ?? null,
  }
}

function SegmentHead({
  task,
  position,
  segmentIndex,
  latest,
}: Pick<SegmentCardProps, 'task' | 'position' | 'segmentIndex'> & {
  latest: JmGenerationAttempt | null
}) {
  return (
    <div className={styles.segmentHead}>
      <strong>第{segmentIndex}段</strong>
      <span className={styles.badge} data-testid={`narration-generation-plan-${segmentIndex}`}>
        {generationPlanLabel(task.kind, position)}
      </span>
      <span
        className={attemptBadgeClass(latest)}
        role="status"
        aria-label={`第${segmentIndex}段生成状态`}
        data-testid={`narration-generation-state-${segmentIndex}`}
        data-status={latest?.status ?? 'none'}
      >
        {generationStatusLabel(latest?.status ?? 'none')}
      </span>
    </div>
  )
}

function SegmentSummary({
  task,
  position,
  segmentIndex,
  segmentText,
  latest,
  hasVersion,
}: Pick<SegmentCardProps, 'task' | 'position' | 'segmentIndex' | 'segmentText'> & {
  latest: JmGenerationAttempt | null
  hasVersion: boolean
}) {
  const plannedResolution = generationResolutionForPlan(task.kind, position)
  return (
    <>
      <p className={styles.metaText}>台词：{segmentText}</p>
      <p className={styles.metaText} data-testid={`narration-generation-meta-${segmentIndex}`}>
        {latest ? attemptMetaOf(latest) : `计划分辨率 ${plannedResolution} · 等待提交`}
      </p>
      <p className={styles.metaText} data-testid={`narration-generation-provider-${segmentIndex}`}>
        {latest ? providerSummaryOf(latest) : '供应商任务号：尚未返回'}
      </p>
      <p className={styles.metaText} data-testid={`narration-generation-version-${segmentIndex}`}>
        {latest?.versionId
          ? `成片版本 v${latest.versionNumber ?? '?'} · ${latest.versionId}`
          : hasVersion
            ? '成片版本：已有'
            : '成片版本：尚无'}
      </p>
    </>
  )
}

function SegmentArtifactSummary({
  segmentIndex,
  latest,
  artifact,
}: {
  segmentIndex: number
  latest: JmGenerationAttempt | null
  artifact: JmGenerationArtifact | null
}) {
  return (
    <>
      <p
        className={styles.metaText}
        data-testid={`narration-generation-artifact-${segmentIndex}`}
        {...(artifact
          ? {
              'data-platform-version-id': artifact.platformVersionId,
              'data-digest': artifact.digest,
              'data-width': String(artifact.width),
              'data-height': String(artifact.height),
            }
          : {})}
      >
        {artifact ? artifactSummaryOf(artifact) : '成片产物：尚无'}
      </p>
      {latest && (
        <div role="note" aria-label="时长来源" className={styles.metaText}>
          {generationDurationOf(latest)}
        </div>
      )}
      <p
        className={styles.metaText}
        data-testid={`narration-generation-references-${segmentIndex}`}
        data-reference-labels={(latest?.references ?? []).map((reference) => reference.label).join(',')}
      >
        {latest ? referencesSummaryOf(latest.references) : '引用：等待提交后记录'}
      </p>
      <p className={styles.metaText} data-testid={`narration-generation-reference-trace-${segmentIndex}`}>
        {latest ? referencesTraceOf(latest.references) : '参考版本：等待提交后记录'}
      </p>
    </>
  )
}

function SegmentContinuityLine({
  segmentIndex,
  continuity,
}: {
  segmentIndex: number
  continuity: JmGenerationContinuity
}) {
  return (
    <p
      className={styles.metaText}
      data-testid={`narration-generation-continuity-${segmentIndex}`}
      data-outfit-mode={continuity.outfitMode}
      data-same-outfit={continuity.sameOutfit ? 'true' : 'false'}
      data-previous-segment={
        continuity.previousSegmentIndex === null ? '' : String(continuity.previousSegmentIndex)
      }
      data-previous-version-id={continuity.previousVersionId ?? ''}
      data-reference-included={continuity.referenceIncluded ? 'true' : 'false'}
    >
      {continuitySummaryOf(continuity)}
    </p>
  )
}

function SegmentPromptAndError({
  segmentIndex,
  latest,
}: {
  segmentIndex: number
  latest: JmGenerationAttempt | null
}) {
  return (
    <>
      {latest ? (
        <details className={styles.metaText}>
          <summary>查看本段生成提示词</summary>
          <p data-testid={`narration-generation-prompt-${segmentIndex}`}>提示词：{latest.prompt}</p>
        </details>
      ) : null}
      {latest?.errorCode || latest?.errorMessage ? (
        <p
          className={styles.noticeError}
          data-testid={`narration-generation-error-${segmentIndex}`}
          data-error-code={latest.errorCode ?? ''}
        >
          {latest.errorCode ? `${latest.errorCode}：` : ''}
          {latest.errorMessage ?? ''}
        </p>
      ) : null}
    </>
  )
}

function SegmentContinuityAndError({
  segmentIndex,
  latest,
}: {
  segmentIndex: number
  latest: JmGenerationAttempt | null
}) {
  const continuity = latest?.continuity ?? null
  return (
    <>
      {continuity ? <SegmentContinuityLine segmentIndex={segmentIndex} continuity={continuity} /> : null}
      <SegmentPromptAndError segmentIndex={segmentIndex} latest={latest} />
    </>
  )
}

function SegmentActionsSection(props: SegmentCardProps & { state: SegmentCardState }) {
  return (
    <SegmentActions
      generation={props.generation}
      segmentIndex={props.segmentIndex}
      working={props.working}
      canWrite={props.canWrite}
      state={props.state}
    />
  )
}

function receiptAttributes(latest: JmGenerationAttempt | null) {
  return {
    'data-status': latest?.status ?? 'none',
    'data-version-id': latest?.versionId ?? '',
    'data-provider-request-id': latest?.providerRequestId ?? '',
  }
}

export function SegmentGenerationCard(props: SegmentCardProps) {
  const state = cardState(props)
  const target = useReceiptTarget(props.segmentIndex)
  const price = useSegmentPrice(props.task, props.segmentIndex, props.generation)
  if (price.priceVersion) state.priceVersion = price.priceVersion
  state.blocked ||= !price.ready
  if (price.canCheckBill && state.latest) state.canRefresh = true
  const { task, position, segmentIndex, segmentText } = props
  const latest = state.latest
  return (
    <li
      {...target}
      className={styles.segmentRow}
      data-testid={`narration-generation-segment-${segmentIndex}`}
      data-segment-index={segmentIndex}
      {...receiptAttributes(latest)}
      data-has-version={state.hasVersion ? 'true' : 'false'}
      data-resolution={latest?.resolution ?? generationResolutionForPlan(task.kind, position)}
    >
      <SegmentHead task={task} position={position} segmentIndex={segmentIndex} latest={latest} />
      <SegmentSummary
        task={task}
        position={position}
        segmentIndex={segmentIndex}
        segmentText={segmentText}
        latest={latest}
        hasVersion={state.hasVersion}
      />
      <UncertainHint segmentIndex={segmentIndex} latest={latest} />
      <SegmentArtifactSummary segmentIndex={segmentIndex} latest={latest} artifact={state.artifact} />
      <SegmentContinuityAndError segmentIndex={segmentIndex} latest={latest} />
      <p
        className={price.ready ? styles.selectedLine : styles.readonlyNote}
        data-testid={`jm-price-${segmentIndex}`}
      >
        {price.message}
      </p>
      <SegmentActionsSection {...props} state={state} />
      <SegmentRemakePreview
        generation={props.generation}
        segmentIndex={segmentIndex}
        taskVersion={props.data.taskVersion}
        working={props.working}
        canWrite={props.canWrite && price.authorized}
      />
      <SegmentHistory segmentIndex={segmentIndex} attempts={state.attempts} />
    </li>
  )
}

export type { SegmentCardProps }
