import type { ImageCreationTask } from '../../../lib/image-creation-types.ts'
import { formatTaskTime } from './image-creation-ui-helpers.ts'
import styles from './ImageCreationTasks.module.css'

function SnapshotReferences({ task }: { task: ImageCreationTask }) {
  const refs = task.snapshot.references
  if (refs.length === 0) return <span data-testid="image-task-references">无参考图</span>
  return (
    <div className={styles.snapshotRefs} data-testid="image-task-references">
      {refs.map((reference) => (
        <span
          key={`${reference.assetId}:${reference.versionId}`}
          className={styles.snapshotRef}
          data-testid="image-task-reference"
          data-asset-id={reference.assetId}
          data-version-id={reference.versionId}
        >
          {reference.name} · {reference.versionId}
        </span>
      ))}
    </div>
  )
}

export function ImageCreationTaskSnapshot({ task }: { task: ImageCreationTask }) {
  return (
    <section className={styles.detailBlock} data-testid="image-task-snapshot">
      <h3>请求快照</h3>
      <p className={styles.snapshotPrompt} data-testid="image-task-prompt">
        {task.snapshot.prompt}
      </p>
      <dl className={styles.kvGrid}>
        <div>
          <dt>模型配置</dt>
          <dd data-testid="image-task-profile">{task.snapshot.profileKey}</dd>
        </div>
        <div>
          <dt>比例</dt>
          <dd data-testid="image-task-ratio">{task.snapshot.aspectRatio}</dd>
        </div>
        <div>
          <dt>数量</dt>
          <dd data-testid="image-task-count">{task.snapshot.count} 张</dd>
        </div>
        <div>
          <dt>提交时间</dt>
          <dd>{formatTaskTime(task.createdAt)}</dd>
        </div>
        <div>
          <dt>参考图</dt>
          <dd>
            <SnapshotReferences task={task} />
          </dd>
        </div>
      </dl>
    </section>
  )
}
