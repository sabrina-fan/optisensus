'use client'

import type { JmGenerationAttempt, JmRemakePreview } from '../../../../../../lib/jm-generation-types.ts'
import { GenerationRemakePreview } from './GenerationRemakePreview.tsx'
import styles from './narration.module.css'
import type { NarrationGenerationState } from './use-narration-generation.ts'

export type SegmentActionState = {
  priceVersion?: string
  latest: JmGenerationAttempt | null
  lastSucceeded: JmGenerationAttempt | null
  hasVersion: boolean
  canRefresh: boolean
  blocked: boolean
}

type ActionProps = {
  generation: NarrationGenerationState
  segmentIndex: number
  working: boolean
}

export function UncertainHint({
  segmentIndex,
  latest,
}: {
  segmentIndex: number
  latest: JmGenerationAttempt | null
}) {
  if (latest?.status !== 'uncertain') return null
  const reference = latest.providerRequestId ?? latest.invocationId ?? '待返回'
  return (
    <p
      className={styles.noticeError}
      data-testid={`narration-generation-uncertain-${segmentIndex}`}
      data-invocation-id={latest.invocationId ?? ''}
      data-provider-request-id={latest.providerRequestId ?? ''}
    >
      {`结果待核对：已保留供应商任务号 ${reference}，将按原授权与原项目查单，不会更换身份或项目重投，也不会重复扣费。`}
    </p>
  )
}

function PrimaryAction({
  generation,
  segmentIndex,
  blocked,
  priceVersion,
  hasVersion,
}: {
  generation: NarrationGenerationState
  segmentIndex: number
  blocked: boolean
  priceVersion?: string | undefined
  hasVersion: boolean
}) {
  if (hasVersion) {
    return (
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`narration-generation-replace-${segmentIndex}`}
        disabled={blocked}
        onClick={() => generation.replace(segmentIndex, priceVersion)}
      >
        确认费用并单段替换
      </button>
    )
  }
  return (
    <button
      className={styles.primaryButton}
      type="button"
      data-testid={`narration-generation-submit-${segmentIndex}`}
      disabled={blocked}
      onClick={() => generation.submit(segmentIndex, priceVersion)}
    >
      确认费用并提交生成
    </button>
  )
}

function DownloadAction({
  generation,
  segmentIndex,
  working,
  lastVersionNumber,
}: ActionProps & { lastVersionNumber: number | null }) {
  return (
    <button
      className={styles.ghostButton}
      type="button"
      data-testid={`narration-generation-download-${segmentIndex}`}
      disabled={working}
      onClick={() => generation.downloadSegment(segmentIndex, lastVersionNumber)}
    >
      {generation.action === `download-${segmentIndex}` ? '正在准备下载…' : '下载当前成片'}
    </button>
  )
}

function RemakePreviewAction({ generation, segmentIndex, working }: ActionProps) {
  return (
    <button
      className={styles.ghostButton}
      type="button"
      data-testid={`narration-generation-remake-preview-${segmentIndex}`}
      disabled={working}
      onClick={() => generation.previewRemake(segmentIndex)}
    >
      {generation.action === `remake-preview-${segmentIndex}` ? '正在生成重做预览…' : '重做并预览消耗'}
    </button>
  )
}

function RefreshAction({
  generation,
  segmentIndex,
  working,
  canWrite,
  latest,
}: ActionProps & { canWrite: boolean; latest: JmGenerationAttempt | null }) {
  return (
    <button
      className={styles.ghostButton}
      type="button"
      data-testid={`narration-generation-refresh-${segmentIndex}`}
      disabled={working || !canWrite}
      onClick={() => generation.refresh(latest?.attemptId)}
    >
      查单
    </button>
  )
}

export function SegmentActions(props: ActionProps & { canWrite: boolean; state: SegmentActionState }) {
  const { generation, segmentIndex, working, canWrite, state } = props
  return (
    <div className={styles.actions}>
      <PrimaryAction
        priceVersion={state.priceVersion}
        generation={generation}
        segmentIndex={segmentIndex}
        blocked={state.blocked}
        hasVersion={state.hasVersion}
      />
      {state.hasVersion ? (
        <DownloadAction
          generation={generation}
          segmentIndex={segmentIndex}
          working={working}
          lastVersionNumber={state.lastSucceeded?.versionNumber ?? null}
        />
      ) : null}
      <RemakePreviewAction generation={generation} segmentIndex={segmentIndex} working={working} />
      {state.canRefresh ? (
        <RefreshAction
          generation={generation}
          segmentIndex={segmentIndex}
          working={working}
          canWrite={canWrite}
          latest={state.latest}
        />
      ) : null}
    </div>
  )
}

export function SegmentRemakePreview(props: {
  generation: NarrationGenerationState
  segmentIndex: number
  taskVersion: number
  working: boolean
  canWrite: boolean
}) {
  const preview: JmRemakePreview | null = props.generation.remakePreview
  if (
    preview === null ||
    preview.taskId !== props.generation.data?.taskId ||
    preview.segmentIndex !== props.segmentIndex ||
    preview.taskVersion !== props.taskVersion
  ) {
    return null
  }
  return (
    <GenerationRemakePreview
      preview={preview}
      action={props.generation.action}
      working={props.working}
      canWrite={props.canWrite}
      onConfirm={() => props.generation.confirmRemake(preview)}
      onCancel={() => props.generation.cancelRemake(props.segmentIndex)}
    />
  )
}
