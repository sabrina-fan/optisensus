'use client'

import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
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
        {attempt.message ?? '响应丢失或服务不可用，暂时无法确认是否已提交。'}
      </p>
      <p>可用上方业务号找回进度，或按原请求重试。重试不会新建任务。</p>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="frame-retry-submit"
        disabled={busy !== null}
        onClick={onRetry}
      >
        重试原请求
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
      <FrameJobCard
        job={controller.job}
        replayed={controller.replayed}
        streamStatus={controller.streamStatus}
        streamError={controller.streamError}
        busy={controller.busy}
        canWrite={canWrite}
        onReconcile={() => void controller.reconcile()}
      />
      {canWrite && (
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
      )}
      {canWrite && controller.attempt?.state === 'unknown' ? (
        <SubmitUnknown
          attempt={controller.attempt}
          busy={controller.busy}
          onRetry={() => void controller.submit()}
        />
      ) : null}
    </div>
  )
}

function RecoveryColumn({ controller, canWrite }: { controller: FrameController; canWrite: boolean }) {
  return (
    <div className={styles.column}>
      <FrameJobHistory
        canWrite={canWrite}
        history={controller.history}
        activeJobId={controller.job?.jobId ?? ''}
        busy={controller.busy}
        onLoad={(jobId) => void controller.loadJobById(jobId)}
        onRecover={(query) => void controller.recover(query)}
        onRefresh={() => void controller.loadHistory()}
      />
      {controller.job && <FrameEventLog events={controller.events} />}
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
  const alerts = <WorkspaceAlerts error={controller.actionError} notice={controller.notice} />
  const recovery = <RecoveryColumn controller={controller} canWrite={canWrite} />
  const current = (
    <ComposerColumn controller={controller} projectRevision={projectRevision} canWrite={canWrite} />
  )
  const tools = { label: '当前任务与附图', children: current }
  return (
    <div className={styles.page} data-testid="frame-jobs-workspace">
      {canWrite ? (
        <WorkspaceLayout variant="editor" label="取帧记录与恢复" toolbar={alerts} tools={tools}>
          {recovery}
        </WorkspaceLayout>
      ) : (
        <WorkspaceLayout variant="browser" label="取帧记录与恢复" toolbar={alerts}>
          <div className={styles.column}>
            {controller.job && current}
            {recovery}
          </div>
        </WorkspaceLayout>
      )}
    </div>
  )
}
