import { formatFeeMicros } from '../../../lib/image-creation-model.ts'
import type { ImageCreationTask } from '../../../lib/image-creation-types.ts'
import styles from './ImageCreation.module.css'

export function ImageCreationTaskUsage({ task }: { task: ImageCreationTask }) {
  const usage = task.usage
  if (usage === null || usage === undefined) {
    return (
      <section className={styles.detailBlock} data-testid="image-task-usage" data-state="empty">
        <h3>积分与 token 用量</h3>
        <p className={styles.emptyInline}>暂无用量回执</p>
      </section>
    )
  }
  return (
    <section
      className={styles.detailBlock}
      data-testid="image-task-usage"
      data-state="ready"
      data-input-tokens={usage.inputTokens}
      data-output-tokens={usage.outputTokens}
      data-total-tokens={usage.totalTokens}
      data-fee-micros={usage.providerFeeMicros}
    >
      <h3>积分与 token 用量</h3>
      <dl className={styles.usageGrid}>
        <div>
          <dt>输入 token</dt>
          <dd>{usage.inputTokens ?? '—'}</dd>
        </div>
        <div>
          <dt>输出 token</dt>
          <dd>{usage.outputTokens ?? '—'}</dd>
        </div>
        <div>
          <dt>合计 token</dt>
          <dd>{usage.totalTokens ?? '—'}</dd>
        </div>
        <div>
          <dt>服务费</dt>
          <dd data-testid="image-task-fee">
            {usage.providerFeeMicros === undefined
              ? '费用未回传'
              : `${formatFeeMicros(usage.providerFeeMicros)}（${usage.providerFeeMicros} micros）`}
          </dd>
        </div>
      </dl>
    </section>
  )
}
