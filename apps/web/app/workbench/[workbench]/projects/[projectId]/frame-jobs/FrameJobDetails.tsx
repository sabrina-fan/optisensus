'use client'
import { usageText, usageUnit } from '../../../../../../lib/usage-amount.ts'

import type { ReactNode } from 'react'
import { mappingEndMs, mappingStartMs } from '../../../../../../lib/frame-jobs-model.ts'
import {
  formatIso,
  formatMs,
  platformExecutionLabel,
  registrationLabel,
  reservationStatusLabel,
  settlementLabel,
  shortHash,
  timeMs,
  type FrameJobReservation,
  type FrameJobView,
  type FrameMediaTime,
} from '../../../../../../lib/frame-jobs-types.ts'
import amount from '../../../../AmountTable.module.css'
import styles from './frame-jobs.module.css'

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function timeText(time: FrameMediaTime): string {
  const ms = timeMs(time)
  return `${formatMs(ms ?? Number.NaN)}（pts ${time.pts} · 时基 ${time.timeBaseNumerator}/${time.timeBaseDenominator}）`
}

function SourceRows({ job }: { job: FrameJobView }) {
  const context = job.intentContext
  return (
    <>
      <DetailRow label="素材版本引用">
        <span
          data-testid="frame-job-source-version"
          data-version-id={job.source.versionId}
          data-object-version={job.source.objectVersion}
          data-marker={context.playerVersion.marker}
        >
          {job.source.versionId} · {job.source.objectVersion}
        </span>
      </DetailRow>
      <DetailRow label="播放器版本">
        <span data-testid="frame-job-player-version">
          {context.playerVersion.fileName} · {context.playerVersion.marker} · {context.playerVersion.kind}
        </span>
      </DetailRow>
      <DetailRow label="对象摘要与大小">
        <span data-testid="frame-job-source-digest" data-sha256={job.source.sha256}>
          SHA-256 {shortHash(job.source.sha256)} · {job.source.byteSize} B · 资产{' '}
          {job.source.assetId ?? '未绑定'}
        </span>
      </DetailRow>
      <DetailRow label="素材授权">
        <span
          data-testid="frame-job-source-auth"
          data-state={job.source.authorizationState}
          data-expires-at={job.source.authorizationExpiresAt}
        >
          {job.source.authorizationState} · 有效至 {formatIso(job.source.authorizationExpiresAt)}
        </span>
      </DetailRow>
    </>
  )
}

function frameSpanText(startMs: number | undefined, endMs: number | undefined): string {
  const start = formatMs(startMs ?? Number.NaN)
  const end = formatMs(endMs ?? Number.NaN)
  return `命中帧起点 ${start}（区间 ${start}–${end}）`
}

function platformActualText(platformActual: FrameMediaTime | undefined): string {
  if (platformActual === undefined) return '未返回（未执行或未知）'
  return `${timeText(platformActual)}（模拟器返回）`
}

function TimingRows({ job }: { job: FrameJobView }) {
  const context = job.intentContext
  const startMs = mappingStartMs(context.mapping)
  const endMs = mappingEndMs(context.mapping)
  const platformActual = job.output?.actual
  return (
    <>
      <DetailRow label="工程修订">
        <span data-testid="frame-job-revision" data-revision={context.projectRevision}>
          v{context.projectRevision}
        </span>
      </DetailRow>
      <DetailRow label="请求点">
        <span data-testid="frame-job-request-point">{timeText(context.requestPoint)}</span>
      </DetailRow>
      <DetailRow label="帧映射">
        <span data-testid="frame-job-mapping">
          {context.mapping.version} · 帧 {context.mapping.frameIndex} · [{context.mapping.frameStartPts},
          {context.mapping.frameEndPts}) · 时基 {context.mapping.timeBaseNumerator}/
          {context.mapping.timeBaseDenominator}
        </span>
      </DetailRow>
      <DetailRow label="实际帧时间">
        <span
          data-testid="frame-job-actual-frame-time"
          data-start-ms={startMs ?? ''}
          data-end-ms={endMs ?? ''}
        >
          {frameSpanText(startMs, endMs)}
        </span>
      </DetailRow>
      <DetailRow label="平台返回 actual">
        <span
          data-testid="frame-platform-actual-time"
          data-ms={platformActual === undefined ? '' : (timeMs(platformActual) ?? '')}
        >
          {platformActualText(platformActual)}
        </span>
      </DetailRow>
      <DetailRow label="附件计数">
        <span data-testid="frame-job-attachments">
          已有 {context.attachmentsBefore} 张 + 当前帧 1 张 = {context.attachmentCount} 张（上限 3）
        </span>
      </DetailRow>
    </>
  )
}

function OutboxBlock({ outbox }: { outbox: FrameJobView['outbox'] }) {
  return (
    <div className={styles.outboxBlock} data-testid="frame-job-outbox">
      <strong>可靠派发记录</strong>
      {outbox.length === 0 ? (
        <p className={styles.note}>无派发记录</p>
      ) : (
        <ul className={styles.outboxList}>
          {outbox.map((entry) => (
            <li
              key={entry.operation}
              data-testid="frame-outbox-item"
              data-operation={entry.operation}
              data-status={entry.status}
            >
              {entry.operation} · {entry.status} · 尝试 {entry.attempts} 次
              {entry.nextAttemptAt ? ` · 下次 ${formatIso(entry.nextAttemptAt)}` : ''}
              {entry.lastErrorCode ? ` · 末次错误 ${entry.lastErrorCode}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function SourceAndTimingSection({ job }: { job: FrameJobView }) {
  return (
    <section className={styles.subPanel} data-testid="frame-job-source-section">
      <h3>素材版本、映射与派发记录</h3>
      <dl className={styles.meta}>
        <SourceRows job={job} />
        <TimingRows job={job} />
      </dl>
      <OutboxBlock outbox={job.outbox} />
    </section>
  )
}

function outputAbsentReason(job: FrameJobView): string {
  if (job.status === 'failed' || job.status === 'cancelled') {
    return `未产生图片；未执行依据：状态 ${job.status}${job.cancelState ? `（${job.cancelState}）` : ''}，无有效登记。`
  }
  if (job.status === 'awaiting_verification') return '平台结果未确认，图片登记未知；不自动另发新单。'
  if (job.status === 'succeeded') return '状态成功但缺少输出记录，按未知处理。'
  if (job.status === 'accepted' || job.status === 'running') return '处理中，图片尚未返回登记。'
  return '尚未派发，图片未产生。'
}

type PresentOutput = NonNullable<FrameJobView['output']>

function outputTypeText(output: PresentOutput): string {
  return `${output.contentType ?? '未知类型'} · ${output.width ?? '?'}×${output.height ?? '?'}`
}

function outputDigestText(output: PresentOutput): string {
  return `SHA-256 ${shortHash(output.sha256)} · ${output.byteSize ?? '?'} B`
}

function outputObjectText(output: PresentOutput): string {
  return `${output.objectVersion ?? '未知'} ← ${output.sourceObjectVersion ?? '未知'}`
}

function outputActualText(output: PresentOutput): string {
  return output.actual ? timeText(output.actual) : '未知'
}

function OutputAbsentSection({ job }: { job: FrameJobView }) {
  return (
    <section className={styles.subPanel} data-testid="frame-job-output-section">
      <h3>图片输出与未执行依据</h3>
      <p className={styles.note} data-testid="frame-output-absent">
        {outputAbsentReason(job)}
      </p>
    </section>
  )
}

function OutputPresentSection({ output }: { output: PresentOutput }) {
  return (
    <section className={styles.subPanel} data-testid="frame-job-output-section">
      <div className={styles.subHead}>
        <h3>图片输出</h3>
        <span className={styles.badge} data-testid="frame-output-evidence" data-kind="模拟">
          模拟
        </span>
      </div>
      <dl
        className={styles.meta}
        data-testid="frame-job-output"
        data-content-type={output.contentType ?? ''}
        data-width={output.width ?? ''}
        data-height={output.height ?? ''}
        data-sha256={output.sha256 ?? ''}
      >
        <DetailRow label="图片类型与尺寸">
          <span data-testid="frame-output-dimensions">{outputTypeText(output)}</span>
        </DetailRow>
        <DetailRow label="图片摘要">
          <span data-testid="frame-output-digest" data-sha256={output.sha256 ?? ''}>
            {outputDigestText(output)}
          </span>
        </DetailRow>
        <DetailRow label="输出对象版本">
          <span data-testid="frame-output-object-version">{outputObjectText(output)}</span>
        </DetailRow>
        <DetailRow label="平台实际时间">
          <span data-testid="frame-output-actual-time">{outputActualText(output)}</span>
        </DetailRow>
      </dl>
      <p className={styles.note}>本机 MP-003 模拟器输出；真实 FFmpeg 取帧、真实图片上传与真实登记未涉及。</p>
    </section>
  )
}

export function OutputSection({ job }: { job: FrameJobView }) {
  if (job.output === null) return <OutputAbsentSection job={job} />
  return <OutputPresentSection output={job.output} />
}

const reservationColumns: [string, (entry: FrameJobReservation) => string][] = [
  ['单位', (entry) => usageUnit(entry.unit)],
  ['模型', (entry) => entry.model],
  ['状态', (entry) => reservationStatusLabel(entry.status)],
  ['预估', (entry) => usageText(entry.unit, entry.estimatedAmount)],
  ['实测', (entry) => usageText(entry.unit, entry.measuredQuantity)],
  ['结算', (entry) => usageText(entry.unit, entry.settledAmount)],
  [
    '冲正/释放原因',
    (entry) =>
      usageText(entry.unit, entry.reversedAmount) + (entry.releaseReason ? ` · ${entry.releaseReason}` : ''),
  ],
]

function ReservationTable({ job }: { job: FrameJobView }) {
  if (job.budget.reservations.length === 0) {
    return (
      <p className={styles.note} data-testid="frame-reservations-empty">
        无预算预留（未配置定价规则或未创建预留）。
      </p>
    )
  }
  return (
    <div className={`${styles.tableWrap} ${amount.wrap}`}>
      <table aria-label="取帧用量与预留" className={styles.table} data-testid="frame-reservations">
        <thead>
          <tr>
            {reservationColumns.map(([label]) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {job.budget.reservations.map((entry) => (
            <tr
              key={entry.reservationId}
              data-testid="frame-reservation"
              data-unit={entry.unit}
              data-status={entry.status}
            >
              {reservationColumns.map(([label, read]) => (
                <td key={label}>
                  <span className={amount.label} aria-hidden="true">
                    {label}
                  </span>
                  <span>{read(entry)}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function usageBasis(job: FrameJobView): string {
  if (job.usageId !== null) return `usageId ${job.usageId}`
  if (job.status === 'failed' || job.status === 'cancelled') {
    return `无用量记录；未执行依据：状态 ${job.status}，不产生扣费。`
  }
  if (job.status === 'awaiting_verification') return '无用量记录；平台是否执行未知，保留待核对。'
  if (job.status === 'succeeded') return '无 usageId（未知），请核对平台与账本。'
  return '尚未产生用量记录。'
}

export function UsageSection({ job }: { job: FrameJobView }) {
  return (
    <section className={styles.subPanel} data-testid="frame-job-usage-section">
      <div className={styles.subHead}>
        <h3>用量与预留账本</h3>
        <span className={styles.badgeRow}>
          <span className={styles.badge} data-testid="frame-usage-evidence" data-kind="模拟">
            用量 · 模拟
          </span>
          <span className={styles.badge} data-testid="frame-ledger-evidence" data-kind="实测">
            账本 · 实测
          </span>
        </span>
      </div>
      <p className={styles.note} data-testid="frame-usage-basis">
        {usageBasis(job)}
      </p>
      <ReservationTable job={job} />
      <p className={styles.note}>
        预留与结算由临时 PostgreSQL 账本实测；用量刻度由本机 MP-003 模拟器提供，真实计费未涉及。
      </p>
    </section>
  )
}

function ReconRow({
  name,
  label,
  value,
  children,
}: {
  name: string
  label: string
  value: string
  children: ReactNode
}) {
  return (
    <div data-testid={`frame-recon-${name}`} data-value={value}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function EvidenceItem({ kind, text }: { kind: string; text: string }) {
  return (
    <li data-testid="frame-evidence-item" data-kind={kind}>
      <span className={styles.evidenceKind}>{kind}</span> {text}
    </li>
  )
}

export function ReconciliationSection({ job }: { job: FrameJobView }) {
  const recon = job.reconciliation
  const attachments = recon.attachments
  return (
    <section className={styles.subPanel} data-testid="frame-job-reconciliation-section">
      <h3>两端对账与验证分级</h3>
      <dl className={styles.meta} data-testid="frame-reconciliation">
        <ReconRow name="business-task" label="业务任务" value={recon.businessTask}>
          {recon.businessTask === 'recorded' ? '已记录（实测）' : recon.businessTask}
        </ReconRow>
        <ReconRow name="business-attempts" label="业务尝试" value={String(recon.businessAttempts)}>
          {recon.businessAttempts} 次（实测）
        </ReconRow>
        <ReconRow name="platform-execution" label="平台执行" value={recon.platformExecution}>
          {platformExecutionLabel(recon.platformExecution)}（
          {recon.platformExecution === 'recorded' ? '模拟' : '未知'}）
        </ReconRow>
        <ReconRow name="platform-attempts" label="平台尝试" value={recon.platformAttempts}>
          未知（契约 v2 投影不提供发起次数）
        </ReconRow>
        <ReconRow
          name="attachments"
          label="附件"
          value={`${attachments.before}+${attachments.attached}=${attachments.total}/${attachments.limit}`}
        >
          已有 {attachments.before} + 本轮 {attachments.attached} = {attachments.total} / 上限{' '}
          {attachments.limit}
        </ReconRow>
        <ReconRow name="registration" label="登记" value={recon.registration}>
          {registrationLabel(recon.registration)}
          {recon.registration === 'recorded' ? '（模拟输出，真实登记未涉及）' : ''}
        </ReconRow>
        <ReconRow name="settlement" label="结算" value={recon.settlement}>
          {settlementLabel(recon.settlement)}（账本实测）
        </ReconRow>
      </dl>
      <ul className={styles.evidenceList} data-testid="frame-evidence-matrix">
        <EvidenceItem
          kind="实测"
          text="素材版本与引用、工程修订、映射、任务与事件、预留与账本（临时 PostgreSQL）"
        />
        <EvidenceItem
          kind="实测"
          text="请求点 750 ms 与命中帧起点 720 ms（规格映射）；平台 actual 另标为模拟"
        />
        <EvidenceItem kind="模拟" text="平台执行、平台事件与输出图片（本机 MP-003 模拟器）" />
        <EvidenceItem kind="模拟" text="用量实测刻度；真实计费未涉及" />
        <EvidenceItem kind="未知" text="平台尝试次数与缺失记录" />
        <EvidenceItem kind="未涉及" text="真实 COS、真实 FFmpeg 精确取帧、跨机持久性与真实逐单对账" />
      </ul>
    </section>
  )
}
