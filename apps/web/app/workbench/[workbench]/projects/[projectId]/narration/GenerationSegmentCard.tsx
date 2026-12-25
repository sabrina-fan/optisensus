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
  generationModeLabel,
  generationPlanLabel,
  generationResolutionForPlan,
  generationStatusLabel,
  providerSummaryOf,
  referencesSummaryOf,
  referencesTraceOf,
} from '../../../../../../lib/jm-generation-format.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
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

type SegmentCardState = {
  attempts: JmGenerationAttempt[]
  latest: JmGenerationAttempt | null
  hasVersion: boolean
  activeAttempt: boolean
  blocked: boolean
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
  const hasVersion = attempts.some((attempt) => attempt.status === 'succeeded' && attempt.versionId !== null)
  const activeAttempt = latest !== null && ACTIVE_STATUSES.includes(latest.status)
  const blocked =
    props.working || !props.canWrite || props.data.stopped || props.data.activeAttemptId !== null
  return { attempts, latest, hasVersion, activeAttempt, blocked, artifact: latest?.artifact ?? null }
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
        <p className={styles.metaText} data-testid={`narration-generation-prompt-${segmentIndex}`}>
          提示词：{latest.prompt}
        </p>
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

function SegmentActions(props: SegmentCardProps & { state: SegmentCardState }) {
  const { generation, segmentIndex, canWrite, working, state } = props
  const latest = state.latest
  const blocked = state.blocked
  return (
    <div className={styles.actions}>
      {state.hasVersion ? (
        <button
          className={styles.ghostButton}
          type="button"
          data-testid={`narration-generation-replace-${segmentIndex}`}
          disabled={blocked}
          onClick={() => generation.replace(segmentIndex)}
        >
          单段替换
        </button>
      ) : (
        <button
          className={styles.primaryButton}
          type="button"
          data-testid={`narration-generation-submit-${segmentIndex}`}
          disabled={blocked}
          onClick={() => generation.submit(segmentIndex)}
        >
          提交生成
        </button>
      )}
      {state.activeAttempt ? (
        <button
          className={styles.ghostButton}
          type="button"
          data-testid={`narration-generation-refresh-${segmentIndex}`}
          disabled={working || !canWrite}
          onClick={() => generation.refresh(latest?.attemptId)}
        >
          查单
        </button>
      ) : null}
    </div>
  )
}

export function SegmentGenerationCard(props: SegmentCardProps) {
  const state = cardState(props)
  const { task, position, segmentIndex, segmentText } = props
  const latest = state.latest
  return (
    <li
      className={styles.segmentRow}
      data-testid={`narration-generation-segment-${segmentIndex}`}
      data-segment-index={segmentIndex}
      data-status={latest?.status ?? 'none'}
      data-has-version={state.hasVersion ? 'true' : 'false'}
      data-version-id={latest?.versionId ?? ''}
      data-provider-request-id={latest?.providerRequestId ?? ''}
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
      <SegmentArtifactSummary segmentIndex={segmentIndex} latest={latest} artifact={state.artifact} />
      <SegmentContinuityAndError segmentIndex={segmentIndex} latest={latest} />
      <SegmentActions {...props} state={state} />
      <SegmentHistory segmentIndex={segmentIndex} attempts={state.attempts} />
    </li>
  )
}

export type { SegmentCardProps }
