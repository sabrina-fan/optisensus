'use client'

import type { WorkflowRun } from '../../../../../../lib/workflow-types.ts'
import styles from './RunHistory.module.css'
import sharedStyles from './workflows.module.css'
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
    <section
      id="workflow-history"
      tabIndex={-1}
      className={sharedStyles.panel}
      data-testid="workflow-run-history"
    >
      <div className={sharedStyles.panelHead}>
        <div>
          <h2>运行历史</h2>
        </div>
        <span className={sharedStyles.kindBadge}>{runs.length} 条</span>
      </div>
      {runs.length === 0 ? (
        <p className={sharedStyles.panelNote} data-testid="workflow-history-empty">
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
                  <small>#{run.runId.slice(-8)}</small>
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
