import { yuan } from '../../../../../../lib/jm-cny.ts'
import { useJmCny } from './JmMoney.tsx'
import type { JmRoundDownload, JmRoundHistory } from '../../../../../../lib/narration-round-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'

function downloadTestId(round: JmRoundHistory, download: JmRoundDownload): string {
  const suffix = download.kind === 'segment' ? `segment-${download.segmentIndex ?? 1}` : download.kind
  return `narration-round-download-${suffix}`
}

function RoundDownloads(props: {
  round: JmRoundHistory
  working: boolean
  onDownload: (download: JmRoundDownload) => void
}) {
  const { round, working, onDownload } = props
  return (
    <div className={styles.actions}>
      {round.downloads.map((download) => (
        <button
          key={`${download.kind}-${download.segmentIndex ?? 'full'}`}
          className={styles.ghostButton}
          type="button"
          data-testid={downloadTestId(round, download)}
          data-kind={download.kind}
          data-file-name={download.fileName ?? ''}
          disabled={working}
          onClick={() => onDownload(download)}
        >
          {download.label}
        </button>
      ))}
    </div>
  )
}

function RoundSegments({ round }: { round: JmRoundHistory }) {
  const cny = useJmCny()
  if (round.segments.length === 0) {
    return <p className={styles.metaText}>本轮无计划分段</p>
  }
  return (
    <ol className={styles.compactList} data-testid="narration-round-segments">
      {round.segments.map((segment) => (
        <li key={segment.index} data-testid={`narration-round-segment-${segment.index}`}>
          第{segment.index}段 · {segment.duration}秒 · {segment.text} · {segment.status} · 花费{' '}
          {cny ? '待核对' : segment.cost}
          {segment.file ? ` · ${segment.file}` : ''}
        </li>
      ))}
    </ol>
  )
}

function RoundItem(props: {
  round: JmRoundHistory
  working: boolean
  onDownload: (round: JmRoundHistory, download: JmRoundDownload) => void
}) {
  const cny = useJmCny()
  const { round, working, onDownload } = props
  return (
    <li
      className={styles.promptSubCard}
      data-testid="narration-round-item"
      data-round-number={round.roundNumber}
      data-round-key={round.roundKey}
      data-status={round.status}
      data-budget={round.budget}
      data-spent={round.spent}
      data-authorized={String(round.authorized)}
      data-output-file={round.output?.fileName ?? ''}
    >
      <div className={styles.subHead}>
        <h4>
          第{round.roundNumber}轮 · {round.name}
        </h4>
        <span className={styles.badge}>{round.authorized ? '已授权计费' : '未授权计费'}</span>
      </div>
      <p className={styles.metaText}>
        归档于 {round.archivedAt} · 预算 {cny ? yuan(round.budget_cny) : round.budget} · 支出{' '}
        {cny ? yuan(round.spent_cny) : round.spent} · {round.authorized ? '已授权计费' : '未授权计费'}
      </p>
      <p className={styles.metaText} data-testid="narration-round-output">
        {round.output
          ? `完整视频：${round.output.fileName}（${round.output.contentType ?? 'video/mp4'}）`
          : '本轮无完整成片'}
      </p>
      <RoundSegments round={round} />
      <RoundDownloads
        round={round}
        working={working}
        onDownload={(download) => onDownload(round, download)}
      />
    </li>
  )
}

export function RestartConfirm(props: {
  task: JmTask
  working: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const { task, working, onConfirm, onCancel } = props
  return (
    <div className={styles.confirmPanel} data-testid="narration-restart-confirm">
      <h3>重新制作第{task.round_number + 1}轮</h3>
      <p className={styles.metaText}>当前任务准备新一轮；上一轮归入历史，不新增任务、不自动生成或扣费。</p>
      <div className={styles.actions}>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="narration-restart-confirm-submit"
          disabled={working}
          onClick={onConfirm}
        >
          确认重新制作
        </button>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-restart-confirm-cancel"
          disabled={working}
          onClick={onCancel}
        >
          取消
        </button>
      </div>
    </div>
  )
}

export function RoundPanelActions(props: {
  task: JmTask
  canWrite: boolean
  disabled: boolean
  onExport: () => void
  onSaveTemplate: () => void
  onOpenRestart: () => void
}) {
  const { task, canWrite, disabled, onExport, onSaveTemplate, onOpenRestart } = props
  return (
    <div className={styles.actions}>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-export-script"
        disabled={disabled}
        onClick={onExport}
      >
        导出剪辑稿（v{task.version}）
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-save-as-template"
        disabled={disabled || !canWrite}
        onClick={onSaveTemplate}
      >
        保存为素材模板
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-task-restart"
        disabled={disabled || !canWrite}
        onClick={onOpenRestart}
      >
        重新制作（保存历史）
      </button>
    </div>
  )
}

export function RoundHistoryCard(props: {
  task: JmTask
  rounds: JmRoundHistory[]
  loaded: boolean
  working: boolean
  onDownload: (round: JmRoundHistory, download: JmRoundDownload) => void
}) {
  const { task, rounds, loaded, working, onDownload } = props
  return (
    <div className={styles.promptSubCard} data-testid="narration-round-history" data-loaded={String(loaded)}>
      <div className={styles.subHead}>
        <h4>历史视频与记录（{rounds.length}轮）</h4>
        <span className={styles.metaText}>
          任务 {task.id} · 当前第{task.round_number}轮
        </span>
      </div>
      {rounds.length === 0 ? (
        <p className={styles.metaText}>暂无历史轮次；重新制作后上一轮会归入历史。</p>
      ) : (
        <ul className={styles.compactList}>
          {rounds.map((round) => (
            <RoundItem key={round.roundKey} round={round} working={working} onDownload={onDownload} />
          ))}
        </ul>
      )}
    </div>
  )
}
