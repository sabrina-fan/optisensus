import type { ImageWorkflowRun } from '../../../../../../lib/image-workflow-types.ts'
import { statusLabel, timeText } from './image-format.ts'
import styles from './image-workflows.module.css'

type RunHistoryProps = {
  runs: ImageWorkflowRun[]
  activeRunId: string | null
  busy: boolean
  onSelect: (runId: string) => void
}

function RunHistoryRow({
  run,
  active,
  disabled,
  onSelect,
}: {
  run: ImageWorkflowRun
  active: boolean
  disabled: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      className={active ? `${styles.historyItem} ${styles.historyItemActive}` : styles.historyItem}
      data-testid="image-workflow-run-history-item"
      data-run-id={run.runId}
      data-status={run.status}
      data-template-version={run.templateVersion}
      data-snapshot-hash={run.templateSnapshotHash}
      aria-pressed={active}
      disabled={disabled}
      onClick={onSelect}
    >
      <span className={styles.historyTitle}>
        {run.templateName} · 模板 v{run.templateVersion}
      </span>
      <span className={styles.historyMeta}>
        <span className={styles.statusPill} data-status={run.status}>
          {statusLabel(run.status)}
        </span>
        <small>
          成功 {run.progress.succeeded}/{run.progress.total} · {timeText(run.createdAt)}
        </small>
      </span>
    </button>
  )
}

export function RunHistory({ runs, activeRunId, busy, onSelect }: RunHistoryProps) {
  return (
    <section className={styles.panel} data-testid="image-workflow-run-history">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>批量运行 · 历史</p>
          <h2>运行记录</h2>
          <p className={styles.panelNote}>
            每次运行冻结模板版本、快照哈希与画布版本；重新打开页面仍可从运行历史查单。
          </p>
        </div>
        <span className={styles.kindBadge}>{runs.length} 条</span>
      </div>
      {runs.length === 0 ? (
        <p className={styles.emptyNote} data-testid="image-workflow-run-empty">
          暂无批量运行记录
        </p>
      ) : (
        <div className={styles.historyList}>
          {runs.map((run) => (
            <RunHistoryRow
              key={run.runId}
              run={run}
              active={run.runId === activeRunId}
              disabled={busy}
              onSelect={() => {
                onSelect(run.runId)
              }}
            />
          ))}
        </div>
      )}
    </section>
  )
}
