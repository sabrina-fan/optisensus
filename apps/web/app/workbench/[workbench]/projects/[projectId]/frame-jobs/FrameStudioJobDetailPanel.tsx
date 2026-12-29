'use client'
import { FrameUsageSummary } from './FrameUsageSummary.tsx'
import { rawQuantity, usageText, usageUnit } from '../../../../../../lib/usage-amount.ts'

import type { StudioJobEvent, StudioJobView } from '../../../../../../lib/frame-studio-api.ts'
import { formatRationalTime } from '../../../../../../lib/frame-studio-rational.ts'
import styles from './frame-studio.module.css'
import { PreviewBox } from './FrameStudioPreviewBox.tsx'
import { JobHeader, LifecycleActions } from './FrameStudioJobStatusSections.tsx'
import { readable, reservationLabel, type PreviewView } from './frame-studio-workspace-model.ts'

export type JobDetailPanelProps = {
  job: StudioJobView | null
  events: readonly StudioJobEvent[]
  preview: PreviewView | null
  previewBusy: boolean
  canWrite: boolean
  lifecycleBusy: 'renew' | 'cancel' | 'retry' | null
  onIssuePreview: () => void
  onRefreshPreview: () => void
  onReloadPreview: () => void
  onRevokePreview: () => void
  onRenew: () => void
  onCancel: () => void
  onRetry: () => void
}

function EmptyJobPanel() {
  return (
    <section className={styles.panel} data-testid="studio-job-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>任务与结果</p>
          <h2>等待提交</h2>
          <p className={styles.note}>提交后在这里查看进度、用量和取帧结果。</p>
        </div>
      </div>
    </section>
  )
}

function jobAttachmentsText(attachments: readonly Record<string, unknown>[]): string {
  if (attachments.length === 0) return '无'
  return attachments
    .map((entry, index) => `#${index + 1} ${readable(entry.label)} ${readable(entry.marker)}`)
    .join('；')
}

function requestTimeText(intent: StudioJobView['intentContext']): string {
  if (!intent.requestPoint) return '—'
  return formatRationalTime(intent.requestPoint, intent.mapping?.sourceFirstPts ?? 0)
}

function JobIntent({ job }: { job: StudioJobView }) {
  const attachments = job.intentContext.attachments ?? []
  return (
    <dl className={styles.meta} data-testid="studio-job-intent">
      <div>
        <dt>请求时间与映射</dt>
        <dd className={styles.mono} data-testid="studio-job-request">
          {requestTimeText(job.intentContext)} · 帧 {job.intentContext.mapping?.frameIndex ?? '—'} · [
          {job.intentContext.mapping?.frameStartPts ?? '—'}, {job.intentContext.mapping?.frameEndPts ?? '—'})
        </dd>
      </div>
      <div>
        <dt>附件</dt>
        <dd data-testid="studio-job-attachments" data-count={attachments.length}>
          {jobAttachmentsText(attachments)}
        </dd>
      </div>
    </dl>
  )
}

function actualOf(
  output: NonNullable<StudioJobView['output']>,
  verification: Record<string, unknown> | undefined,
): { pts: number; timeBaseNumerator: number; timeBaseDenominator: number } | undefined {
  if (output.actual) return output.actual
  const verificationActual = verification?.actual
  if (typeof verificationActual !== 'object' || verificationActual === null) return undefined
  const record = verificationActual as Record<string, unknown>
  if (typeof record.pts !== 'number') return undefined
  return record as { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
}

function OutputVerification({
  output,
  verification,
}: {
  output: NonNullable<StudioJobView['output']>
  verification: Record<string, unknown>
}) {
  const actual = actualOf(output, verification)
  const verified = verification.verified === true
  return (
    <dl
      className={styles.meta}
      data-testid="studio-output-verification"
      data-verified={String(verified)}
      data-format={readable(verification.format)}
      data-width={readable(verification.width)}
      data-height={readable(verification.height)}
      data-saved-seconds={readable(verification.savedSeconds)}
      data-marker={readable(verification.marker)}
      data-actual-pts={readable((verification.actual as Record<string, unknown> | undefined)?.pts)}
    >
      <div>
        <dt>输出校验</dt>
        <dd className={styles.mono}>
          已验证 {verified ? '是' : '否'} · {readable(verification.format)} · {readable(verification.width)}×
          {readable(verification.height)} · 质量 {readable(verification.qualityPercent)}% · 保存{' '}
          {readable(verification.savedSeconds)} 秒
        </dd>
      </div>
      <div>
        <dt>实际 PTS 与对象</dt>
        <dd className={styles.mono} data-testid="studio-output-actual">
          {actual
            ? `PTS ${actual.pts} / 时基 ${actual.timeBaseNumerator}/${actual.timeBaseDenominator}`
            : '未证明'}{' '}
          · {readable(output.objectVersion)} · {readable(output.byteSize)} 字节 · sha256{' '}
          {readable(output.sha256)}
        </dd>
      </div>
      <div>
        <dt>帧标记</dt>
        <dd>
          <code data-testid="studio-output-marker">{readable(verification.marker)}</code>
        </dd>
      </div>
    </dl>
  )
}

function OutputRegistration({ registration }: { registration: Record<string, unknown> }) {
  return (
    <dl
      className={styles.meta}
      data-testid="studio-output-registration"
      data-registered={String(registration.registered === true)}
      data-asset-id={readable(registration.assetId)}
      data-version-number={readable(registration.versionNumber)}
    >
      <div>
        <dt>结果登记与持有</dt>
        <dd className={styles.mono}>
          已登记 {registration.registered === true ? '是' : '否'} · 素材 {readable(registration.assetId)} ·
          版本 v{readable(registration.versionNumber)} · {readable(registration.category)}/
          {readable(registration.purpose)} · {readable(registration.fileName)}
        </dd>
      </div>
    </dl>
  )
}

function OutputBox({ output }: { output: NonNullable<StudioJobView['output']> }) {
  const verification = output.verification
  const registration = output.registration
  const usage = output.usage
  return (
    <div className={styles.outputBox}>
      <h3>验图与登记</h3>
      {verification ? (
        <OutputVerification output={output} verification={verification} />
      ) : (
        <p className={styles.note} data-testid="studio-output-missing">
          尚无通过校验的输出；失败或未执行时不发布、不登记、不结算。
        </p>
      )}
      {registration ? <OutputRegistration registration={registration} /> : null}
      {usage ? (
        <p className={styles.mono} data-testid="studio-output-usage">
          中台用量 {readable(usage.usageId)} · 执行 {readable(usage.executionId)} · 来源{' '}
          {readable((usage as Record<string, unknown>).source)}
        </p>
      ) : null}
    </div>
  )
}

function Reservations({ job }: { job: StudioJobView }) {
  return (
    <div className={styles.usageBox} data-testid="studio-job-reservations">
      {job.reservations.map((entry) => (
        <p
          key={entry.reservationId}
          className={styles.mono}
          data-testid="studio-reservation"
          data-unit={entry.unit}
          data-status={entry.status}
          data-settled-amount={rawQuantity(entry.settledAmount)}
          data-measured={rawQuantity(entry.measuredQuantity) ?? ''}
        >
          预留 {usageUnit(entry.unit)} · {reservationLabel(entry.status)}（{entry.status}） · 预估{' '}
          {usageText(entry.unit, entry.estimatedAmount)} · 实测{' '}
          {usageText(entry.unit, entry.measuredQuantity)} · 结算 {usageText(entry.unit, entry.settledAmount)}{' '}
          · 冲正 {usageText(entry.unit, entry.reversedAmount)}
          {entry.releasedAmount !== undefined && <> · 释放 {usageText(entry.unit, entry.releasedAmount)}</>}
          {entry.releaseReason ? ` · ${entry.releaseReason}` : ''}
        </p>
      ))}
    </div>
  )
}

function EventsBox({ events }: { events: readonly StudioJobEvent[] }) {
  return (
    <div className={styles.eventsBox} data-testid="studio-job-events">
      <h3>事件与副作用证据</h3>
      <ul>
        {events.map((event) => (
          <li key={event.seq} data-testid="studio-event" data-type={event.type} data-seq={event.seq}>
            <code>{event.type}</code> · {event.createdAt}
          </li>
        ))}
        {events.length === 0 ? <li data-testid="studio-event-empty">尚无事件</li> : null}
      </ul>
    </div>
  )
}

export function JobDetailPanel(props: JobDetailPanelProps) {
  const job = props.job
  if (job === null) return <EmptyJobPanel />
  const verified = job.output?.verification?.verified === true
  return (
    <section
      className={styles.panel}
      id="frame-current-job"
      tabIndex={-1}
      data-testid="studio-job-panel"
      data-job-id={job.jobId}
      data-status={job.status}
      data-version-id={job.source.versionId}
    >
      <JobHeader job={job} />
      <LifecycleActions
        job={job}
        canWrite={props.canWrite}
        busy={props.lifecycleBusy}
        onRenew={props.onRenew}
        onCancel={props.onCancel}
        onRetry={props.onRetry}
      />
      <FrameUsageSummary status={job.status} reservations={job.reservations} />
      <PreviewBox
        preview={props.preview}
        previewBusy={props.previewBusy}
        previewAllowed={job.status === 'succeeded' && verified}
        onIssuePreview={props.onIssuePreview}
        onRefreshPreview={props.onRefreshPreview}
        onReloadPreview={props.onReloadPreview}
        onRevokePreview={props.onRevokePreview}
      />
      <details className={styles.jobDetails}>
        <summary>取帧参数与输出登记</summary>
        {job.output ? <OutputBox output={job.output} /> : null}
        <JobIntent job={job} />
      </details>
      <details className={styles.jobDetails}>
        <summary>用量与任务动态</summary>
        <Reservations job={job} />
        <EventsBox events={props.events} />
      </details>
    </section>
  )
}
