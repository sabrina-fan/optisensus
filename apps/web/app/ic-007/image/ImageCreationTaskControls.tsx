import type { ImageCreationTask } from '../../../lib/image-creation-types.ts'
import styles from './ImageCreationTasks.module.css'

type ControlsProps = {
  task: ImageCreationTask
  canWrite: boolean
  busy: boolean
  onCollect: (task: ImageCreationTask) => void
  onRecover: (task: ImageCreationTask, mode: 'lookup' | 'resubmit') => void
  onRetry: (task: ImageCreationTask) => void
}

function PendingControls({ task, canWrite, busy, onCollect }: ControlsProps) {
  return (
    <div className={styles.actionRow} data-testid="image-task-pending">
      <p>任务已受理。查询完成后，符合要求的图片会自动归档。</p>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="image-task-collect"
        onClick={() => onCollect(task)}
        disabled={!canWrite || busy}
      >
        查询并归档
      </button>
    </div>
  )
}

function RecoverControls({ task, canWrite, busy, onRecover }: ControlsProps) {
  const { lookupOnly, split, modelId, configVersion } = task.snapshot
  return (
    <div className={styles.actionRow} data-testid="image-task-uncertain">
      <p>
        {lookupOnly
          ? '结果待核，请查询原单。查询不会再次生成或计费。'
          : '响应未确认。按原键重发时，已受理的原单沿用原结果，未受理的请求可能首次计费。'}
      </p>
      {(lookupOnly || split) && modelId && configVersion ? (
        <button
          type="button"
          className={styles.primaryButton}
          disabled={!canWrite || busy}
          onClick={() => onRecover(task, 'lookup')}
        >
          只查原单
        </button>
      ) : null}
      {!lookupOnly && (
        <button
          type="button"
          className={styles.smallButton}
          data-testid="image-task-recover"
          onClick={() => onRecover(task, 'resubmit')}
          disabled={!canWrite || busy}
        >
          确认按原键重发（可能首次计费）
        </button>
      )}
    </div>
  )
}

function RetryControls({ task, canWrite, busy, onRetry }: ControlsProps) {
  return (
    <div className={styles.actionRow} data-testid="image-task-failed">
      {task.snapshot.split ? (
        <p>仅重试第 {task.snapshot.split.index} 张，新增 1 次请求，可能重新计费。其他图片不会重发。</p>
      ) : (
        <p>生成失败，未归档图片。重试将使用原参数和参考图发起新请求，可能重新计费。</p>
      )}
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="image-task-retry"
        onClick={() => onRetry(task)}
        disabled={!canWrite || busy}
      >
        {task.snapshot.split ? '确认重试这一张' : '重试生成'}
      </button>
    </div>
  )
}

export function ImageCreationTaskControls(props: ControlsProps) {
  if (props.task.status === 'pending') return <PendingControls {...props} />
  if (props.task.status === 'uncertain') return <RecoverControls {...props} />
  if (props.task.status === 'failed') return <RetryControls {...props} />
  return null
}
