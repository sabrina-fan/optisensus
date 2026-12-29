'use client'

import type { RemakeBasis, RemakeFrame } from '../../../lib/remake-types.ts'
import { DetailCell } from './RemakeDetailCell.tsx'
import type { BusyKind } from './remake-workspace-model.ts'
import contentStyles from './RemakeContent.module.css'
import styles from './Remake.module.css'

function frameStatusLabel(status: RemakeFrame['status']): string {
  if (status === 'ready') return '已生成依据'
  if (status === 'rejected') return '已拒绝 · 未生成依据'
  return '处理中'
}

function frameStatusClass(status: RemakeFrame['status']): string {
  if (status === 'ready') return contentStyles.statusReady ?? ''
  if (status === 'rejected') return contentStyles.statusRejected ?? ''
  return contentStyles.statusPending ?? ''
}

function FrameHeader({ frame }: { frame: RemakeFrame }) {
  return (
    <div className={contentStyles.frameHeader}>
      <span
        className={`${contentStyles.statusBadge} ${frameStatusClass(frame.status)}`}
        data-testid="frame-status"
      >
        {frameStatusLabel(frame.status)}
      </span>
      <span className={`${styles.mono} ${contentStyles.frameId}`} data-testid="frame-id">
        {frame.id}
      </span>
    </div>
  )
}

function FrameMeta({ frame }: { frame: RemakeFrame }) {
  return (
    <dl className={contentStyles.frameMeta}>
      <div>
        <dt>请求键</dt>
        <dd className={styles.mono} data-testid="frame-request-key">
          {frame.requestKey}
        </dd>
      </div>
      <div>
        <dt>请求时间点（秒）</dt>
        <dd data-testid="frame-requested-seconds">{frame.requestedSeconds}</dd>
      </div>
      <div>
        <dt>落点时间点（秒）</dt>
        <dd data-testid="frame-point-seconds">{frame.pointSeconds ?? '—'}</dd>
      </div>
      <div>
        <dt>落点时长（秒）</dt>
        <dd data-testid="frame-duration-seconds">{frame.durationSeconds ?? '—'}</dd>
      </div>
      <div>
        <dt>任务</dt>
        <dd data-testid="frame-task-id">
          <span className={styles.mono}>{frame.taskId}</span>
          <span>{` · ${frame.taskStatus}`}</span>
        </dd>
      </div>
      <div>
        <dt>执行编号</dt>
        <dd className={styles.mono} data-testid="frame-execution-id">
          {frame.executionId ?? '—'}
        </dd>
      </div>
    </dl>
  )
}

function BasisTimingCells({ basis }: { basis: RemakeBasis }) {
  return (
    <>
      <DetailCell label="实际显示时间点（秒）" value={basis.actualSeconds} testId="frame-actual-seconds" />
      <DetailCell
        label="实际显示帧 PTS"
        value={`${basis.actual.pts} × ${basis.actual.timeBaseNumerator}/${basis.actual.timeBaseDenominator} 秒`}
        testId="frame-actual-pts"
        mono
      />
      <DetailCell label="帧时长（秒）" value={basis.frameDurationSeconds} testId="frame-frame-duration" />
    </>
  )
}

function BasisSourceCells({ basis }: { basis: RemakeBasis }) {
  return (
    <>
      <DetailCell label="锁定源版本" value={basis.sourceVersionId} testId="frame-source-version-id" mono />
      <DetailCell
        label="锁定源对象版本"
        value={basis.sourceObjectVersion}
        testId="frame-source-object-version"
        mono
      />
      <DetailCell label="锁定源摘要" value={basis.sourceSha256} testId="frame-source-sha256" mono />
      <DetailCell
        label="源显示尺寸"
        value={`${basis.sourceWidth}×${basis.sourceHeight}`}
        testId="frame-source-dimensions"
      />
    </>
  )
}

function BasisOutputCells({ basis }: { basis: RemakeBasis }) {
  return (
    <>
      <DetailCell label="输出内容类型" value={basis.output.contentType} testId="frame-output-content-type" />
      <DetailCell
        label="输出对象版本"
        value={basis.output.objectVersion}
        testId="frame-output-object-version"
        mono
      />
      <DetailCell label="输出摘要 SHA-256" value={basis.output.sha256} testId="frame-output-sha256" mono />
      <DetailCell
        label="输出尺寸"
        value={`${basis.output.width}×${basis.output.height}`}
        testId="frame-output-dimensions"
      />
      <DetailCell label="输出字节数" value={String(basis.output.byteSize)} testId="frame-output-bytes" />
    </>
  )
}

function BasisBlock({ frame, basis }: { frame: RemakeFrame; basis: RemakeBasis }) {
  return (
    <div
      className={contentStyles.basisBox}
      data-testid="frame-basis"
      data-source-version-id={basis.sourceVersionId}
      data-source-object-version={basis.sourceObjectVersion}
      data-source-sha256={basis.sourceSha256}
      data-actual-seconds={basis.actualSeconds}
      data-actual-pts={String(basis.actual.pts)}
      data-actual-time-base-numerator={String(basis.actual.timeBaseNumerator)}
      data-actual-time-base-denominator={String(basis.actual.timeBaseDenominator)}
      data-output-sha256={basis.output.sha256}
      data-output-object-version={basis.output.objectVersion}
      data-output-width={String(basis.output.width)}
      data-output-height={String(basis.output.height)}
      data-output-byte-size={String(basis.output.byteSize)}
      data-output-content-type={basis.output.contentType}
    >
      <h4>帧依据 · {frame.id}</h4>
      <dl className={contentStyles.basisGrid}>
        <BasisTimingCells basis={basis} />
        <BasisSourceCells basis={basis} />
        <BasisOutputCells basis={basis} />
      </dl>
    </div>
  )
}

function FrameRejection({ frame }: { frame: RemakeFrame }) {
  return (
    <div
      className={contentStyles.errorBox}
      data-testid="frame-error"
      data-code={frame.error?.code ?? ''}
      data-reason={frame.error?.reason ?? ''}
      role="alert"
    >
      <strong>未生成依据</strong>
      <span>
        {`${frame.error?.message ?? '取帧结果无效'}${frame.error?.code ? `（${frame.error.code}）` : ''}`}
      </span>
    </div>
  )
}

function FramePending({
  frame,
  canWrite,
  busy,
  onReconcile,
}: {
  frame: RemakeFrame
  canWrite: boolean
  busy: BusyKind
  onReconcile: (frameId: string) => void
}) {
  return (
    <div className={contentStyles.pendingBox} data-testid="frame-pending">
      <span>取帧处理中，执行完成后点击刷新以核对实际显示帧与输出依据。</span>
      {canWrite ? (
        <button
          type="button"
          className={styles.button}
          data-testid="frame-refresh-button"
          onClick={() => onReconcile(frame.id)}
          disabled={busy !== null}
        >
          {busy === 'reconcile' ? '正在刷新…' : '刷新状态'}
        </button>
      ) : null}
    </div>
  )
}

function FrameItem({
  frame,
  selected,
  canWrite,
  busy,
  onReconcile,
}: {
  frame: RemakeFrame
  selected: boolean
  canWrite: boolean
  busy: BusyKind
  onReconcile: (frameId: string) => void
}) {
  return (
    <li
      className={
        selected ? `${contentStyles.frameItem} ${contentStyles.frameItemActive}` : contentStyles.frameItem
      }
      data-testid="remake-frame-item"
      data-frame-id={frame.id}
      data-reference-id={frame.referenceId}
      data-request-key={frame.requestKey}
      data-status={frame.status}
      data-task-id={frame.taskId}
      data-task-status={frame.taskStatus}
      data-execution-id={frame.executionId ?? ''}
      data-selected={String(selected)}
    >
      <FrameHeader frame={frame} />
      <FrameMeta frame={frame} />
      {frame.basis ? <BasisBlock frame={frame} basis={frame.basis} /> : null}
      {frame.status === 'rejected' ? <FrameRejection frame={frame} /> : null}
      {frame.status === 'pending' ? (
        <FramePending frame={frame} canWrite={canWrite} busy={busy} onReconcile={onReconcile} />
      ) : null}
    </li>
  )
}

export function FramesPanel({
  frames,
  loading,
  error,
  selectedFrameId,
  canWrite,
  busy,
  onReconcile,
}: {
  frames: readonly RemakeFrame[]
  loading: boolean
  error: string | null
  selectedFrameId: string | null
  canWrite: boolean
  busy: BusyKind
  onReconcile: (frameId: string) => void
}) {
  return (
    <section className={styles.panel} data-testid="remake-frames-panel">
      <div className={styles.panelHeader}>
        <h2>取帧结果与依据</h2>
        <span className={styles.muted}>{frames.length} 条</span>
      </div>
      {loading ? (
        <p className={styles.muted} data-testid="remake-frames-loading">
          正在加载取帧记录…
        </p>
      ) : error ? (
        <p className={styles.errorText} role="alert" data-testid="remake-frames-error">
          {error}
        </p>
      ) : frames.length === 0 ? (
        <p className={styles.empty} data-testid="remake-frames-empty">
          尚未取帧。提交时间点后，取帧完成会在此展示实际显示帧与输出依据。
        </p>
      ) : (
        <ul className={contentStyles.frameList}>
          {frames.map((frame) => (
            <FrameItem
              key={frame.id}
              frame={frame}
              selected={frame.id === selectedFrameId}
              canWrite={canWrite}
              busy={busy}
              onReconcile={onReconcile}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
