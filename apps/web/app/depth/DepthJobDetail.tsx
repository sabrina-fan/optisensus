'use client'

import type { DepthJob } from '../../lib/depth-types.ts'
import {
  DEPTH_STATUS_LABELS,
  hasCompleteTrajectory,
  writebackStatusOf,
  writebackTextOf,
} from './depth-job-model.ts'
import { DepthResultPanel } from './DepthResultPanel.tsx'
import styles from './DepthJobPanel.module.css'

function detailStateOf(job: DepthJob): string {
  if (job.status === 'succeeded') return hasCompleteTrajectory(job) ? 'success' : 'error'
  return job.status === 'failed' ? 'error' : job.status
}

function statusLabelOf(job: DepthJob): string {
  if (job.status === 'succeeded' && !hasCompleteTrajectory(job)) return '轨迹不完整'
  return DEPTH_STATUS_LABELS[job.status] ?? job.status
}

type ErrorParts = { code: string; message: string }

function errorPartsOf(job: DepthJob): ErrorParts {
  const error = job.error
  if (error === null) return { code: '', message: '' }
  return { code: error.code, message: error.message }
}

function outcomeMessageOf(job: DepthJob): string {
  if (job.status === 'pending') {
    return `等待中：任务已提交，尚无完整轨迹与回写。协调截止 ${job.deadlineAt}`
  }
  const { code, message } = errorPartsOf(job)
  if (job.status === 'cancelled') {
    return `已取消：${message || '深度任务已取消，未回写画布'}（${code}）`
  }
  if (job.status === 'timed_out') {
    return `已超时：${message || '深度任务超时，未回写画布'}（${code}）`
  }
  return `失败：${message || '未生成完整轨迹与回写'}（${code}）`
}

function OutcomeBox({ job, children }: { job: DepthJob; children?: React.ReactNode }) {
  return (
    <div
      className={children ? undefined : job.status === 'pending' ? styles.pendingBox : styles.errorBox}
      data-testid="depth-job-outcome"
      data-state={job.status}
      data-code={job.error?.code ?? ''}
      data-status={job.error?.status === undefined ? '' : String(job.error.status)}
      data-reason={job.error?.reason ?? ''}
    >
      {children || outcomeMessageOf(job)}
    </div>
  )
}

function SourceCells({ job }: { job: DepthJob }) {
  return (
    <>
      <div>
        <dt>来源素材</dt>
        <dd className={styles.mono} data-testid="depth-source-asset-id">
          {job.source.assetId}
        </dd>
      </div>
      <div>
        <dt>来源版本</dt>
        <dd className={styles.mono} data-testid="depth-source-version-id">
          {job.source.versionId}
        </dd>
      </div>
      <div>
        <dt>来源摘要</dt>
        <dd className={styles.mono} data-testid="depth-source-sha256">
          {job.source.sha256}
        </dd>
      </div>
      <div>
        <dt>来源类型</dt>
        <dd data-testid="depth-source-media-type">{job.source.mediaType}</dd>
      </div>
    </>
  )
}

function TimingCells({ job }: { job: DepthJob }) {
  return (
    <>
      <div>
        <dt>源帧 / 时间轴</dt>
        <dd data-testid="depth-detail-timeline">
          {job.frameCount} 帧 · 间隔 {job.frameIntervalMs} ms · 时长 {job.frameCount * job.frameIntervalMs} ms
        </dd>
      </div>
      <div>
        <dt>分段计划</dt>
        <dd data-testid="depth-detail-segments">
          {job.segmentCount} 段 · 上限 {job.segmentFrameLimit} 帧 · 重叠 {job.segmentOverlapFrames} 帧 · 重排{' '}
          {job.result ? job.result.reorderedFrames : '—'} 帧
        </dd>
      </div>
      <div>
        <dt>相机运动输入</dt>
        <dd data-testid="depth-detail-camera-motion">
          {job.cameraMotion.length === 0
            ? '未提供'
            : job.cameraMotion.map((key) => `帧${key.frame}:(${key.dx},${key.dy})`).join(' ')}
        </dd>
      </div>
      <div>
        <dt>提交 / 完成</dt>
        <dd className={styles.mono}>
          {job.submittedAt ?? '—'} / {job.completedAt ?? '—'}
        </dd>
      </div>
    </>
  )
}

function InvocationList({ job }: { job: DepthJob }) {
  return (
    <div className={styles.invocationBlock}>
      <h5>模型分段调用</h5>
      <ul className={styles.invocationList}>
        {job.invocations.map((item) => (
          <li
            key={item.segmentIndex}
            className={styles.invocationItem}
            data-testid="depth-invocation"
            data-segment-index={String(item.segmentIndex)}
            data-status={item.status}
            data-start-frame={String(item.startFrame)}
            data-end-frame={String(item.endFrame)}
            data-frame-count={String(item.frameCount)}
            data-invocation-id={item.invocationId ?? ''}
            data-error-code={item.errorCode ?? ''}
            data-error-message={item.errorMessage ?? ''}
            data-cancel-error-code={item.cancelErrorCode ?? ''}
          >
            <span>
              段 {item.segmentIndex} · 帧 {item.startFrame}–{item.endFrame}（{item.frameCount} 帧）· 状态{' '}
              {item.status}
            </span>
            {item.invocationId ? <span className={styles.mono}>{item.invocationId}</span> : null}
            {item.errorCode ? (
              <span className={styles.errorText}>
                {item.errorCode}: {item.errorMessage ?? ''}
              </span>
            ) : null}
            {item.cancelErrorCode ? (
              <span className={styles.errorText} data-testid="depth-invocation-cancel-error">
                取消失败：{item.cancelErrorCode}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function DepthDetailHeader({ job }: { job: DepthJob }) {
  return (
    <>
      <div className={styles.detailHeader}>
        <h4>深度任务详情</h4>
        <span
          className={styles.statusBadge}
          data-testid="depth-job-status"
          data-status={job.status}
          data-state={detailStateOf(job)}
        >
          {statusLabelOf(job)}
        </span>
      </div>
      {writebackStatusOf(job) === 'written' ? (
        <details className={styles.diagnostics}>
          <summary>已回写画布 · 查看版本</summary>
          <p
            className={styles.writeback}
            data-testid="depth-writeback-status"
            data-status={writebackStatusOf(job)}
          >
            {writebackTextOf(job)}
          </p>
        </details>
      ) : (
        <p
          className={styles.writeback}
          data-testid="depth-writeback-status"
          data-status={writebackStatusOf(job)}
        >
          {writebackTextOf(job)}
        </p>
      )}
    </>
  )
}

export function DepthJobDetail(props: {
  workspaceId: string
  workbench: string
  projectId: string
  job: DepthJob
  children?: React.ReactNode
}) {
  const { job } = props
  const result = job.status === 'succeeded' && hasCompleteTrajectory(job) ? job.result : null
  return (
    <section
      className={styles.detail}
      data-testid="depth-job-detail"
      data-job-id={job.id}
      data-status={job.status}
      data-state={detailStateOf(job)}
      data-trigger={job.trigger}
      data-profile-key={job.profileKey}
      data-frame-count={String(job.frameCount)}
      data-frame-interval-ms={String(job.frameIntervalMs)}
      data-segment-count={String(job.segmentCount)}
      data-reordered-frames={result ? String(result.reorderedFrames) : ''}
      data-camera-compensated={result ? String(result.trajectory.cameraCompensated) : ''}
      data-tracked-frames={result ? String(result.trajectory.trackedFrames) : ''}
      data-source-frame-count={result ? String(result.trajectory.sourceFrameCount) : ''}
      data-video-available={String(job.videoAvailable)}
      data-writeback-status={writebackStatusOf(job)}
    >
      <DepthDetailHeader job={job} />
      {result ? (
        <DepthResultPanel
          workspaceId={props.workspaceId}
          workbench={props.workbench}
          projectId={props.projectId}
          job={job}
          result={result}
        />
      ) : (
        <OutcomeBox job={job}>{props.children}</OutcomeBox>
      )}
      <details key={job.id} className={styles.diagnostics}>
        <summary>任务与调用详情</summary>
        <p className={styles.mono} data-testid="depth-job-id">
          {job.id} · {job.trigger} · {job.profileKey}
        </p>
        <dl className={styles.detailGrid}>
          <SourceCells job={job} />
          <TimingCells job={job} />
        </dl>
        <InvocationList job={job} />
      </details>
    </section>
  )
}
