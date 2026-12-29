'use client'

import { FormMessage } from '@optisensus/ui'
import { useEffect, useRef } from 'react'
import { RejectionPanel } from './RejectionPanel.tsx'
import type { WorkflowFailure } from './workflow-control.ts'
import sharedStyles from './workflows.module.css'
import styles from './WorkflowWorkspace.module.css'

export function WorkspaceFeedback({
  failure,
  loading,
  retry,
}: {
  failure: WorkflowFailure | null
  loading: boolean
  retry: () => void
}) {
  const retrying = useRef(false)
  const feedback = useRef<HTMLDivElement>(null)
  const error = failure?.kind === 'request' ? failure.message : null
  const rejection = failure?.kind === 'rejection' ? failure.rejection : null

  useEffect(() => {
    if (loading) return
    if (error || rejection) feedback.current?.focus()
    else if (retrying.current) document.getElementById('workflow-current')?.focus()
    retrying.current = false
  }, [error, loading, rejection])

  return (
    <div className={styles.feedback} tabIndex={-1} ref={feedback}>
      {error ? (
        <>
          <FormMessage kind="error" testId="workflow-error">
            {error}
          </FormMessage>
          <p className={sharedStyles.panelNote}>重新读取样例和历史，不会再次提交任务。</p>
          <button
            type="button"
            className="os-button os-button--secondary"
            onClick={() => {
              retrying.current = true
              retry()
            }}
          >
            重新加载工作流
          </button>
        </>
      ) : null}
      {rejection ? <RejectionPanel rejection={rejection} /> : null}
      {loading ? (
        <p role="status" className={sharedStyles.panelNote}>
          正在加载工作流样例与运行历史…
        </p>
      ) : null}
    </div>
  )
}
