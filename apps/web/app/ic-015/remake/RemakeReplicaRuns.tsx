'use client'

import { timingSummary } from '../../../lib/ic-dub.ts'
import type {
  RemakeDownloadGrant,
  RemakePlanDetail,
  RemakePlanEngine,
  RemakePlanRun,
} from '../../../lib/remake-plan-types.ts'
import contentStyles from './RemakeContent.module.css'
import replicaStyles from './RemakeReplica.module.css'
import styles from './Remake.module.css'

function RunsHeader({
  engines,
  selectedEngine,
  onSelectEngine,
  disabled,
  onPreview,
  onExport,
}: {
  engines: readonly RemakePlanEngine[]
  selectedEngine: 'self' | 'internal-popost'
  onSelectEngine: (engine: 'self' | 'internal-popost') => void
  disabled: boolean
  onPreview: () => void
  onExport: () => void
}) {
  return (
    <div className={styles.panelHeader}>
      <h3>预览、导出与中断恢复</h3>
      <div className={styles.importControls}>
        <select
          className={styles.select}
          aria-label="预览与导出引擎"
          data-testid="replica-engine-select"
          value={selectedEngine}
          disabled={disabled}
          onChange={(event) => onSelectEngine(event.target.value as 'self' | 'internal-popost')}
        >
          {engines.map((item) => (
            <option key={item.engine} value={item.engine}>
              {`${item.label}${item.license.approved ? '' : '（未放行）'}`}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles.button}
          data-testid="replica-preview-button"
          disabled={disabled}
          onClick={onPreview}
        >
          生成预览
        </button>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="replica-export-button"
          disabled={disabled}
          onClick={onExport}
        >
          导出复刻成片
        </button>
      </div>
    </div>
  )
}

function RunActionButtons({
  run,
  canWrite,
  busy,
  blockRunActions,
  onAction,
}: {
  run: RemakePlanRun
  canWrite: boolean
  busy: boolean
  blockRunActions: boolean
  onAction: (action: 'cancel' | 'recover' | 'grant') => void
}) {
  const cancellable = canWrite && (run.status === 'queued' || run.status === 'running')
  const recoverable = canWrite && (run.status === 'interrupted' || run.status === 'failed')
  const guarded = busy || blockRunActions
  return (
    <>
      {cancellable ? (
        <button
          type="button"
          className={styles.button}
          data-testid={`replica-run-cancel-${run.runId}`}
          disabled={guarded}
          onClick={() => onAction('cancel')}
        >
          取消
        </button>
      ) : null}
      {recoverable ? (
        <button
          type="button"
          className={styles.button}
          data-testid={`replica-run-recover-${run.runId}`}
          disabled={guarded}
          onClick={() => onAction('recover')}
        >
          中断恢复
        </button>
      ) : null}
      {run.status === 'succeeded' ? (
        <button
          type="button"
          className={styles.button}
          data-testid={`replica-run-grant-${run.runId}`}
          disabled={busy}
          onClick={() => onAction('grant')}
        >
          下载授权
        </button>
      ) : null}
    </>
  )
}

function RunRow({
  run,
  active,
  canWrite,
  busy,
  blockRunActions,
  onSelect,
  onAction,
}: {
  run: RemakePlanRun
  active: boolean
  canWrite: boolean
  busy: boolean
  blockRunActions: boolean
  onSelect: () => void
  onAction: (action: 'cancel' | 'recover' | 'grant') => void
}) {
  return (
    <li
      className={
        active ? `${contentStyles.frameItem} ${contentStyles.frameItemActive}` : contentStyles.frameItem
      }
      data-testid="replica-run-item"
      data-run-id={run.runId}
      data-kind={run.kind}
      data-status={run.status}
      data-version={String(run.version)}
      data-attempt={String(run.attempt)}
      data-output-sha={run.outputSha256 ?? ''}
    >
      <div className={contentStyles.frameHeader}>
        <button type="button" className={styles.button} onClick={onSelect}>
          {`${run.kind === 'preview' ? '预览' : '导出'} v${run.version} · ${run.status}`}
        </button>
        <span className={styles.mono}>{`attempt ${run.attempt}`}</span>
        {run.outputSha256 ? (
          <span className={styles.mono}>{`sha ${run.outputSha256.slice(0, 12)}`}</span>
        ) : null}
        <RunActionButtons
          run={run}
          canWrite={canWrite}
          busy={busy}
          blockRunActions={blockRunActions}
          onAction={onAction}
        />
      </div>
      {run.errorMessage ? <p className={styles.errorText}>{run.errorMessage}</p> : null}
    </li>
  )
}

function formatReviewSummary(review: NonNullable<RemakePlanRun['review']>): string {
  const unreplaced = review.unreplacedShots.join(',') || '无'
  const replaced = review.replacedShots.join(',') || '无'
  const flagged = review.flagged.join(',') || '无'
  const audio = review.audioMatch ?? '—'
  return `帧数 ${review.outputFrames}/${review.referenceFrames} · 音轨相关性 ${audio} · 未替换镜头 ${unreplaced} · 已替换镜头 ${replaced} · 需复看 ${flagged}`
}

function PreviewOutcome({ run }: { run: RemakePlanRun | null }) {
  if (run?.status !== 'succeeded' || run.kind !== 'preview' || !run.playback) return null
  return (
    <img
      src={run.playback.url}
      alt="复刻预览图"
      className={replicaStyles.replicaPreview}
      data-testid="replica-preview-image"
    />
  )
}

type Review = NonNullable<RemakePlanRun['review']>
type ReviewDubbing = NonNullable<Review['dubbing']>

function DubbingOutcome({ dubbing }: { dubbing: ReviewDubbing }) {
  return (
    <>
      <p className={styles.muted}>{timingSummary(null, dubbing.analysis)}</p>
      {dubbing.scenes.map((audio, i) => (
        <p className={styles.muted} key={i}>
          第 {i + 1} 镜 · {timingSummary(audio, null) || '未配音'}
        </p>
      ))}
    </>
  )
}

function ReviewNotes({ notes }: { notes: Review['notes'] }) {
  return notes.map((note, i) => (
    <p className={styles.hint} key={i}>
      {note}
    </p>
  ))
}

function ReviewOutcome({ run }: { run: RemakePlanRun | null }) {
  const review = run?.review
  if (!review) return null
  return (
    <div className={contentStyles.basisBox} data-testid="replica-review-report">
      <h4>成片核对报告</h4>
      <p className={styles.muted}>{formatReviewSummary(review)}</p>
      {review.dubbing ? (
        <>
          <DubbingOutcome dubbing={review.dubbing} />
          <ReviewNotes notes={review.notes} />
        </>
      ) : null}
    </div>
  )
}

function GrantOutcome({
  activeRun,
  grant,
  busy,
  onDownload,
}: {
  activeRun: RemakePlanRun | null
  grant: RemakeDownloadGrant | null
  busy: boolean
  onDownload: () => void
}) {
  if (!grant || activeRun?.status !== 'succeeded' || activeRun.outputVersionId !== grant.versionId)
    return null
  return (
    <p
      className={styles.status}
      data-testid="replica-grant-info"
      data-sha256={grant.sha256}
      data-bytes={String(grant.bytes)}
      data-expires-at={grant.expiresAt}
      data-file-name={grant.fileName}
    >
      {`已签发 ${grant.fileName}（${grant.bytes} 字节，SHA-256 ${grant.sha256.slice(0, 16)}…）`}
      <button
        type="button"
        className={styles.button}
        data-testid="replica-download-grant"
        disabled={busy}
        onClick={onDownload}
      >
        下载复刻文件
      </button>
    </p>
  )
}

function RunOutcome({
  activeRun,
  grant,
  busy,
  onDownload,
}: {
  activeRun: RemakePlanRun | null
  grant: RemakeDownloadGrant | null
  busy: boolean
  onDownload: () => void
}) {
  return (
    <>
      <PreviewOutcome run={activeRun} />
      <ReviewOutcome run={activeRun} />
      <GrantOutcome activeRun={activeRun} grant={grant} busy={busy} onDownload={onDownload} />
    </>
  )
}

export function RemakeReplicaRuns(props: {
  engines: readonly RemakePlanEngine[]
  selectedEngine: 'self' | 'internal-popost'
  onSelectEngine: (engine: 'self' | 'internal-popost') => void
  blockRender: boolean
  blockRunActions: boolean
  detail: RemakePlanDetail
  selectedRunId: string | null
  onSelectRun: (runId: string) => void
  grant: RemakeDownloadGrant | null
  canWrite: boolean
  busy: string | null
  onPreview: () => void
  onExport: () => void
  onDownloadGrant: () => void
  onRunAction: (runId: string, action: 'cancel' | 'recover' | 'grant') => void
}) {
  const activeRun =
    props.detail.runs.find((item) => item.runId === props.selectedRunId) ?? props.detail.runs[0] ?? null
  return (
    <div className={styles.extractBox} data-testid="replica-runs-box">
      <RunsHeader
        engines={props.engines}
        selectedEngine={props.selectedEngine}
        onSelectEngine={props.onSelectEngine}
        disabled={!props.canWrite || props.busy !== null || props.blockRender}
        onPreview={props.onPreview}
        onExport={props.onExport}
      />
      <ul className={contentStyles.frameList}>
        {props.detail.runs.map((run) => (
          <RunRow
            key={run.runId}
            run={run}
            active={run.runId === activeRun?.runId}
            canWrite={props.canWrite}
            busy={props.busy !== null}
            blockRunActions={props.blockRunActions}
            onSelect={() => props.onSelectRun(run.runId)}
            onAction={(action) => props.onRunAction(run.runId, action)}
          />
        ))}
      </ul>
      <RunOutcome
        activeRun={activeRun}
        grant={props.grant}
        busy={props.busy !== null}
        onDownload={props.onDownloadGrant}
      />
    </div>
  )
}
