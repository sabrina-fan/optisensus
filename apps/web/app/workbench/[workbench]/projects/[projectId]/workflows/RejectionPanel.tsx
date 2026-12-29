'use client'

import type { WorkflowRejection } from '../../../../../../lib/workflow-types.ts'
import styles from './RejectionPanel.module.css'
import sharedStyles from './workflows.module.css'

export function RejectionPanel({ rejection }: { rejection: WorkflowRejection }) {
  return (
    <section
      className={`${styles.rejection} ${sharedStyles.reveal}`}
      role="alert"
      data-testid="workflow-rejection"
      data-code={rejection.code}
    >
      <div>
        <p className={styles.rejectionEyebrow}>执行被拒绝</p>
        <h3>{rejection.title}</h3>
        <p>
          {rejection.code === 'WORKFLOW_CYCLE' ? '请解除步骤之间的循环依赖。' : '请补全必需输入后再运行。'}
          未创建运行记录或任务。
        </p>
        <details className={sharedStyles.definition}>
          <summary>查看校验详情</summary>
          <p>{rejection.message}</p>
          <code>{rejection.code}</code>
        </details>
      </div>
    </section>
  )
}
