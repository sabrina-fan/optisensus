'use client'

import { referenceReconfirmPendingText } from '../../../../../../lib/jm-reference-form.ts'
import type { ReferenceState } from '../../../../../../lib/jm-reference-types.ts'
import styles from './narration.module.css'

export function ReferenceReconfirmBar(props: {
  state: ReferenceState
  disabled: boolean
  error: string | null
  onReconfirm: () => void
}) {
  const { state, disabled, error, onReconfirm } = props
  const stale = state.pendingReconfirmSegmentIndexes
  return (
    <div className={styles.actions} data-testid="jm-reference-reconfirm">
      <span
        className={styles.metaText}
        data-testid="jm-reference-reconfirm-status"
        data-stale={stale.join(',')}
      >
        {referenceReconfirmPendingText(stale)}
      </span>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="jm-reference-reconfirm-button"
        disabled={disabled || stale.length === 0}
        onClick={onReconfirm}
      >
        重新确认当前参考
      </button>
      {error ? (
        <span className={styles.noticeError} data-testid="jm-reference-reconfirm-error">
          {error}
        </span>
      ) : null}
    </div>
  )
}
