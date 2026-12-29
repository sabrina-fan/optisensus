'use client'

import contentStyles from './RemakeContent.module.css'
import styles from './Remake.module.css'

export function DetailCell({
  label,
  value,
  testId,
  mono,
}: {
  label: string
  value: string
  testId: string
  mono?: boolean
}) {
  return (
    <div className={contentStyles.detailCell}>
      <dt>{label}</dt>
      <dd className={mono ? styles.mono : undefined} data-testid={testId}>
        {value}
      </dd>
    </div>
  )
}
