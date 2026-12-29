'use client'

import { isActiveTranscriptionStatus } from '../../../../../../lib/jm-transcription-form.ts'
import type { JmTranscriptionView } from '../../../../../../lib/jm-transcription-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { TranscriptionOptions } from './TranscriptionOptions.tsx'
import { TranscriptionProgress } from './TranscriptionProgress.tsx'
import { TranscriptionPunctuationPreview } from './TranscriptionPunctuationPreview.tsx'
import { TranscriptionReview } from './TranscriptionReview.tsx'
import { TranscriptionUploadField } from './TranscriptionUploadField.tsx'
import { useTranscription } from './use-transcription.ts'
import type { TranscriptionRunState } from './use-transcription-run.ts'
import type { TranscriptionStateValue } from './use-transcription-state.ts'
import type { TranscriptionUploadState } from './use-transcription-upload.ts'
import type { SpeechTranscriptionModelState } from './use-speech-transcription-model.ts'
import styles from './transcription.module.css'

function PanelHeader() {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>语音转写与标点恢复</p>
        <h2>对标视频转写</h2>
        <p className={styles.metaText}>
          保留识别原文与人工校订版；标点预览不改词、不自动保存，重新识别前自动备份现有文案。
        </p>
      </div>
    </div>
  )
}

function StateStatus({
  loading,
  error,
  onRetry,
}: {
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  if (loading) {
    return (
      <p className={styles.metaText} data-testid="transcription-loading">
        正在加载转写状态…
      </p>
    )
  }
  if (!error) return null
  return (
    <div className={styles.noticeError} data-testid="transcription-load-error" role="alert">
      <span>{error}</span>
      <button className={styles.smallButton} type="button" onClick={onRetry}>
        重试
      </button>
    </div>
  )
}

function TranscribeHints({ canWrite, hasTask }: { canWrite: boolean; hasTask: boolean }) {
  return (
    <>
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="transcription-readonly">
          当前账号为只读成员：可查看转写结果与回听文本，不能上传、转写、补全标点或保存修改。
        </p>
      ) : null}
      {!hasTask ? (
        <p className={styles.metaText} data-testid="transcription-needs-task">
          请先保存口播任务草稿，再上传对标视频与提取文案。
        </p>
      ) : null}
    </>
  )
}

type ControlProps = {
  model: SpeechTranscriptionModelState
  state: TranscriptionStateValue
  upload: TranscriptionUploadState
  run: TranscriptionRunState
  canWrite: boolean
  busy: boolean
  active: boolean
  taskId: string
}

function hasAvailableModel(model: SpeechTranscriptionModelState): boolean {
  return model.selectedProfile?.available === true && model.transcribeModel !== ''
}

function controlFlags(props: ControlProps) {
  if (!props.canWrite || props.busy || props.active) {
    return { upload: true, options: true, start: true }
  }
  const uploading = props.upload.uploading || props.run.starting
  return {
    upload: uploading,
    options: props.run.starting,
    start:
      uploading ||
      props.taskId.length === 0 ||
      props.state.benchmark === null ||
      !hasAvailableModel(props.model),
  }
}

function TranscriptionControls(props: ControlProps) {
  const { model, state, upload, run } = props
  const flags = controlFlags(props)
  return (
    <div className={styles.controlColumn}>
      <TranscriptionUploadField upload={upload} benchmark={state.benchmark} disabled={flags.upload} />
      <TranscriptionOptions model={model} disabled={flags.options} />
      <div className={styles.actionRow}>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="transcription-start-button"
          disabled={flags.start}
          onClick={run.start}
        >
          {run.starting ? '正在提交转写…' : '提取文案到下方'}
        </button>
        {state.transcription?.originalText ? (
          <p className={styles.metaText} data-testid="transcription-replace-hint">
            重新识别会替换下方文案；现有文案会单独备份。
          </p>
        ) : null}
      </div>
      {run.error ? (
        <p className={styles.noticeError} role="alert" data-testid="transcription-run-error">
          {run.error}
        </p>
      ) : null}
      {state.transcription ? <TranscriptionProgress transcription={state.transcription} /> : null}
    </div>
  )
}

function hasReviewContent(transcription: JmTranscriptionView | null): boolean {
  if (!transcription) return false
  if (
    transcription.originalText !== null ||
    transcription.segments.length > 0 ||
    transcription.backups.length > 0
  ) {
    return true
  }
  return transcription.status === 'succeeded'
}

function ReviewPlaceholder({ active }: { active: boolean }) {
  return (
    <div className={styles.reviewColumn}>
      <p className={styles.metaText} data-testid="transcription-empty">
        {active
          ? '正在识别台词，完成后将在此显示回听校对结果。'
          : '尚未转写；上传对标视频并点击“提取文案到下方”。'}
      </p>
    </div>
  )
}

function ReviewArea(props: {
  current: JmTranscriptionView | null
  active: boolean
  script: string
  canWrite: boolean
  previewUrl: string | null
  previewError: string | null
}) {
  if (!props.current || !hasReviewContent(props.current)) {
    return <ReviewPlaceholder active={props.active} />
  }
  return (
    <div className={styles.reviewColumn}>
      <TranscriptionReview
        transcription={props.current}
        script={props.script}
        canWrite={props.canWrite}
        previewUrl={props.previewUrl}
        previewError={props.previewError}
      />
    </div>
  )
}

function punctuationDisabledFor(canWrite: boolean, busy: boolean, active: boolean, hasTask: boolean) {
  if (!canWrite || busy || active) return true
  return !hasTask
}

type PanelProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  script: string
  canWrite: boolean
  busy: boolean
  onScriptChange: (value: string) => void
  onSucceeded: () => void
}

function usePanelState(props: PanelProps) {
  const currentTaskId = props.currentTask?.id ?? ''
  const transcription = useTranscription({
    workspaceId: props.workspaceId,
    projectId: props.projectId,
    currentTaskId,
    roundKey: props.currentTask?.round_key ?? null,
    script: props.script,
    canWrite: props.canWrite,
    onScriptChange: props.onScriptChange,
    onSucceeded: props.onSucceeded,
  })
  const current = transcription.state.transcription
  const active = current !== null && isActiveTranscriptionStatus(current.status)
  return { currentTaskId, transcription, current, active }
}

export function TranscriptionPanel(props: PanelProps) {
  const { currentTaskId, transcription, current, active } = usePanelState(props)
  const punctuationDisabled = punctuationDisabledFor(
    props.canWrite,
    props.busy,
    active,
    currentTaskId.length > 0,
  )
  return (
    <div
      className={styles.panel}
      data-testid="narration-transcription"
      data-can-write={props.canWrite ? 'true' : 'false'}
    >
      <PanelHeader />
      <TranscribeHints canWrite={props.canWrite} hasTask={currentTaskId.length > 0} />
      <StateStatus
        loading={transcription.state.loading}
        error={transcription.state.error}
        onRetry={transcription.state.reload}
      />
      <div className={styles.columns}>
        <TranscriptionControls
          model={transcription.model}
          state={transcription.state}
          upload={transcription.upload}
          run={transcription.run}
          canWrite={props.canWrite}
          busy={props.busy}
          active={active}
          taskId={currentTaskId}
        />
        <ReviewArea
          current={current}
          active={active}
          script={props.script}
          canWrite={props.canWrite}
          previewUrl={transcription.state.previewUrl}
          previewError={transcription.state.previewError}
        />
      </div>
      <TranscriptionPunctuationPreview preview={transcription.preview} disabled={punctuationDisabled} />
    </div>
  )
}
