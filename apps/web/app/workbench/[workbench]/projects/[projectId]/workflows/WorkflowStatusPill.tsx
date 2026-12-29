import styles from './WorkflowStatusPill.module.css'

const STATUS_CLASSES = new Map<string, string | undefined>([
  ['pending', styles.status_pending],
  ['running', styles.status_running],
  ['waiting', styles.status_waiting],
  ['waiting_confirmation', styles.status_waiting_confirmation],
  ['succeeded', styles.status_succeeded],
  ['failed', styles.status_failed],
])

export function workflowStatusClass(status: string): string | undefined {
  return STATUS_CLASSES.get(status)
}

export function WorkflowStatusPill({
  status,
  label,
  testId,
}: {
  status: string
  label: string
  testId: string
}) {
  const statusClass = workflowStatusClass(status)
  const className = statusClass ? `${styles.statusPill} ${statusClass}` : styles.statusPill
  return (
    <span className={className} data-testid={testId} data-status={status}>
      {label}
    </span>
  )
}
