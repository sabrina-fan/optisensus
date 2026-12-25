'use client'

import { SOURCE_LABELS, segmentNumbers } from '../../../../../../lib/narration-tour-form.ts'
import type { JmTourDetail } from '../../../../../../lib/narration-tour-types.ts'
import styles from './narration.module.css'

function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source
}

function VersionItem({ version }: { version: JmTourDetail['route_versions'][number] }) {
  return (
    <li className={styles.taskItem} data-testid={`tour-route-version-${version.route_version}`}>
      <div className={styles.taskItemHead}>
        <strong>路线 v{version.route_version}</strong>
        <span className={styles.badge}>{sourceLabel(version.source)}</span>
      </div>
      <p className={styles.metaText}>
        任务 v{version.task_version} · 摘要 {version.snapshot_digest.slice(0, 12)}
        {version.snapshot
          ? ` · ${version.snapshot.route_plan.segment_count} 段 · ${version.snapshot.route_plan.stops.join(' → ')}`
          : ''}
      </p>
    </li>
  )
}

function OperationItem({ operation }: { operation: JmTourDetail['operations'][number] }) {
  const pacing = operation.summary.pacing as Record<string, unknown> | undefined
  const warning = typeof pacing?.warning === 'string' ? pacing.warning : ''
  return (
    <li className={styles.taskItem} data-testid={`tour-operation-${operation.sequence}`}>
      <div className={styles.taskItemHead}>
        <strong>
          #{operation.sequence} {sourceLabel(operation.kind)}
        </strong>
        <span className={styles.badge}>
          任务 v{operation.before_task_version} → v{operation.after_task_version}
        </span>
      </div>
      <p className={styles.selectedLine} data-testid={`tour-operation-result-${operation.sequence}`}>
        更新 {segmentNumbers(operation.updated_segments)}；保持原样{' '}
        {segmentNumbers(operation.unchanged_segments)}
      </p>
      <p className={styles.metaText}>
        路线 v{operation.before_route_version ?? 0} → v{operation.after_route_version}
        {warning.length > 0 ? ` · ${warning}` : ''}
      </p>
    </li>
  )
}

export function TourHistoryPanel({ detail }: { detail: JmTourDetail }) {
  return (
    <div className={styles.sectionBlock} data-testid="tour-history-panel">
      <div className={styles.subHead}>
        <h3>路线版本与操作历史</h3>
        <span className={styles.metaText} data-testid="tour-history-route-version">
          当前路线 v{detail.route_version} · {detail.operations.length} 条操作
        </span>
      </div>
      <ul className={styles.taskList} data-testid="tour-route-versions">
        {detail.route_versions.map((version) => (
          <VersionItem key={version.id} version={version} />
        ))}
      </ul>
      <ul className={styles.taskList} data-testid="tour-operations">
        {detail.operations.map((operation) => (
          <OperationItem key={operation.id} operation={operation} />
        ))}
      </ul>
    </div>
  )
}
