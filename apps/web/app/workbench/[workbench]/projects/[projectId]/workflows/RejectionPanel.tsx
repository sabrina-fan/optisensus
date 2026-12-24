'use client'

import type { WorkflowRejection } from '../../../../../../lib/workflow-types.ts'
import styles from './workflows.module.css'

export function RejectionPanel({ rejection }: { rejection: WorkflowRejection }) {
  return (
    <section
      className={styles.rejection}
      role="alert"
      data-testid="workflow-rejection"
      data-code={rejection.code}
    >
      <div>
        <p className={styles.rejectionEyebrow}>执行被拒绝</p>
        <h3>{rejection.title}</h3>
        <p>{rejection.message}</p>
      </div>
      <div className={styles.rejectionCode}>
        <span>服务端错误码</span>
        <code>{rejection.code}</code>
        <small>写前校验失败，未创建运行记录或任务。</small>
      </div>
    </section>
  )
}
