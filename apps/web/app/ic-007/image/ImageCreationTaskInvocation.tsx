import type { ImageCreationTask } from '../../../lib/image-creation-types.ts'
import styles from './ImageCreationTasks.module.css'

export function ImageCreationTaskInvocation({ task }: { task: ImageCreationTask }) {
  const invocation = task.invocation
  return (
    <section className={styles.detailBlock} data-testid="image-task-invocation">
      <h3>模型请求</h3>
      <dl className={styles.kvGrid}>
        <div>
          <dt>调用单号</dt>
          <dd data-testid="image-task-invocation-id">{task.invocationId ?? '未返回'}</dd>
        </div>
        <div>
          <dt>调用状态</dt>
          <dd data-testid="image-task-invocation-status">{invocation?.status ?? '—'}</dd>
        </div>
        <div>
          <dt>供应商 / 模型</dt>
          <dd>{invocation ? `${invocation.provider} / ${invocation.modelId}` : '—'}</dd>
        </div>
        <div>
          <dt>配置版本</dt>
          <dd>{invocation ? `v${invocation.configVersion}` : '—'}</dd>
        </div>
        <div>
          <dt>幂等键</dt>
          <dd className={styles.mono}>{task.idempotencyKey}</dd>
        </div>
        <div>
          <dt>恢复标记</dt>
          <dd data-testid="image-task-replayed">
            {task.replayed === true ? '已重放，未重复派发' : '首次派发'}
          </dd>
        </div>
      </dl>
    </section>
  )
}
