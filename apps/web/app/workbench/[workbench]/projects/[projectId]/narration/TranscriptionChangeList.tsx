'use client'

import { formatMsClock } from '../../../../../../lib/jm-transcription-form.ts'
import type { JmPunctuationChange } from '../../../../../../lib/jm-transcription-types.ts'
import styles from './transcription.module.css'

export function TranscriptionChangeList({
  changes,
  testIdPrefix,
}: {
  changes: readonly JmPunctuationChange[]
  testIdPrefix: string
}) {
  if (changes.length === 0) return null
  return (
    <ul className={styles.changeList}>
      {changes.map((change, index) => (
        <li key={`${change.position}-${index}`} data-testid={`${testIdPrefix}-${index}`}>
          <span>位置 {change.position}：</span>
          <code>{change.from.length > 0 ? change.from : '（无）'}</code>
          <span> → </span>
          <code>{change.to.length > 0 ? change.to : '（删除）'}</code>
          {change.startMs !== null ? (
            <span>
              {' '}
              · {formatMsClock(change.startMs)}—{formatMsClock(change.endMs)}
            </span>
          ) : null}
          <span> · {change.reason}</span>
        </li>
      ))}
    </ul>
  )
}
