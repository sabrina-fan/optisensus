'use client'

import type { WorkflowRun } from '../../../../../../lib/workflow-types.ts'
import styles from './workflows.module.css'
import { runStatusLabel, timeText } from './workflow-format.ts'

export function RunHistory({
  runs,
  activeRunId,
  onSelect,
}: {
  runs: WorkflowRun[]
  activeRunId: string | null
  onSelect: (runId: string) => void
}) {
  return (
    <section className={styles.panel} data-testid="workflow-run-history">
      <div className={styles.panelHead}>
        <div>
          <h2>运行历史</h2>
          <p className={styles.panelNote}>每次运行固定创建时的定义版本快照，可按运行回看步骤与尝试记录。</p>
        </div>
        <span className={styles.kindBadge}>{runs.length} 条</span>
      </div>
      {runs.length === 0 ? (
        <p className={styles.panelNote} data-testid="workflow-run-empty">
          暂无运行历史
        </p>
      ) : (
        <ul className={styles.historyList}>
          {runs.map((run) => (
            <li key={run.runId}>
              <button
                type="button"
                className={styles.historyItem}
                data-testid="workflow-run-item"
                data-run-id={run.runId}
                data-status={run.status}
                aria-pressed={run.runId === activeRunId}
                onClick={() => {
                  onSelect(run.runId)
                }}
              >
                <span className={styles.historyName}>
                  {run.name} · v{run.workflowVersion}
                </span>
                <span className={styles.historyMeta}>
                  <span className={styles.historyStatus} data-status={run.status}>
                    {runStatusLabel(run.status)}
                  </span>
                  <small>{timeText(run.createdAt)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
