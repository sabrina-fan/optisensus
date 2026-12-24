'use client'

import type { FrameVersionKey } from '../../../../../../lib/frame-jobs-model.ts'
import { FrameComposer } from './FrameComposer.tsx'
import { FrameEventLog } from './FrameEventLog.tsx'
import { FrameJobCard } from './FrameJobCard.tsx'
import { FrameJobHistory } from './FrameJobHistory.tsx'
import { useFrameJobsController, type FrameAttemptView } from './useFrameJobsController.ts'
import styles from './frame-jobs.module.css'

function SubmitUnknown({
  attempt,
  busy,
  onRetry,
}: {
  attempt: FrameAttemptView
  busy: string | null
  onRetry: () => void
}) {
  return (
    <section
      className={styles.reviewBox}
      data-testid="frame-submit-unknown"
      data-intent-key={attempt.intentKey}
    >
      <strong>提交结果待核对</strong>
      <p>
        业务号 <code data-testid="frame-attempt-intent-key">{attempt.intentKey}</code>：
        {attempt.message ?? '响应丢失或服务不可用，无法确认是否已落库。'}
      </p>
      <p>可重试提交原请求（复用同一业务号与请求体，不生成新意图），或按业务号在右侧找回原单。</p>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="frame-retry-submit"
        disabled={busy !== null}
        onClick={onRetry}
      >
        重试同键提交
      </button>
    </section>
  )
}

function WorkspaceAlerts({
  error,
  notice,
}: {
  error: { message: string; code?: string; status: number } | null
  notice: string
}) {
  return (
    <>
      {notice ? (
        <p className={styles.notice} role="status" data-testid="frame-action-notice">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          className={styles.errorBanner}
          role="alert"
          data-testid="frame-action-error"
          data-code={error.code ?? ''}
          data-status={error.status}
        >
          {error.message}
        </p>
      ) : null}
    </>
  )
}

type FrameController = ReturnType<typeof useFrameJobsController>

function ComposerColumn({
  controller,
  projectRevision,
  canWrite,
}: {
  controller: FrameController
  projectRevision: number
  canWrite: boolean
}) {
  return (
    <div className={styles.column}>
      <FrameComposer
        draft={controller.draft}
        dispatchDraft={controller.dispatchDraft}
        projectRevision={projectRevision}
        canWrite={canWrite}
        busy={controller.busy}
        blockedReason={controller.attachReason}
        blockedMessage={controller.attachMessage}
        attempt={controller.attempt}
        onSubmit={() => void controller.submit()}
      />
      {controller.attempt?.state === 'unknown' ? (
        <SubmitUnknown
          attempt={controller.attempt}
          busy={controller.busy}
          onRetry={() => void controller.submit()}
        />
      ) : null}
      <FrameJobCard
        job={controller.job}
        replayed={controller.replayed}
        streamStatus={controller.streamStatus}
        streamError={controller.streamError}
        busy={controller.busy}
        canWrite={canWrite}
        onReconcile={() => void controller.reconcile()}
      />
    </div>
  )
}

function RecoveryColumn({ controller }: { controller: FrameController }) {
  return (
    <div className={styles.column}>
      <FrameJobHistory
        history={controller.history}
        activeJobId={controller.job?.jobId ?? ''}
        busy={controller.busy}
        onLoad={(jobId) => void controller.loadJobById(jobId)}
        onRecover={(query) => void controller.recover(query)}
        onRefresh={() => void controller.loadHistory()}
      />
      <FrameEventLog events={controller.events} />
    </div>
  )
}

export function FrameJobsWorkspace({
  base,
  projectId,
  projectRevision,
  canWrite,
  initialJobId,
  initialVersion,
}: {
  base: string
  projectId: string
  projectRevision: number
  canWrite: boolean
  initialJobId: string
  initialVersion: FrameVersionKey
}) {
  const controller = useFrameJobsController({
    base,
    projectId,
    projectRevision,
    canWrite,
    initialJobId,
    initialVersion,
  })
  return (
    <div className={styles.page} data-testid="frame-jobs-workspace">
      <WorkspaceAlerts error={controller.actionError} notice={controller.notice} />
      <div className={styles.grid}>
        <ComposerColumn controller={controller} projectRevision={projectRevision} canWrite={canWrite} />
        <RecoveryColumn controller={controller} />
      </div>
    </div>
  )
}
