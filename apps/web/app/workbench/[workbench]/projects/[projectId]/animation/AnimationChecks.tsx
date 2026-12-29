'use client'

import type { AnimationCheckView } from '../../../../../../lib/animation-model.ts'
import styles from './animation-render.module.css'

export function AnimationChecks({
  listTestId,
  itemTestId,
  checks,
}: {
  listTestId: string
  itemTestId: string
  checks: readonly AnimationCheckView[]
}) {
  return (
    <ul className={styles.checkGrid} data-testid={listTestId}>
      {checks.map((check) => (
        <li
          key={check.key}
          className={check.passed ? styles.checkPass : styles.checkFail}
          data-testid={itemTestId}
          data-check-key={check.key}
          data-passed={String(check.passed)}
        >
          <span className={styles.checkMark} aria-hidden="true">
            {check.passed ? '✓' : '✗'}
          </span>
          {check.label}
        </li>
      ))}
    </ul>
  )
}
