'use client'

import type { JmTask } from '../../../../../../lib/narration-types.ts'
import type { JmSegmentReviewsState } from '../../../../../../lib/jm-review-types.ts'
import { SegmentCard, type SegmentCardProps } from './SegmentReviewSegment.tsx'
import { SegmentScreen } from './StudioFilm.tsx'
import { TASK_STATUS_LABELS } from './segment-review-format.ts'
import styles from './segment-review.module.css'
import {
  useSegmentReview,
  type SegmentReviewModels,
  type SegmentReviewNotice,
  type SegmentReviewState,
} from './use-segment-review.ts'

function ReadonlyNote({ canWrite }: { canWrite: boolean }) {
  if (canWrite) return null
  return (
    <p className={styles.readonlyNote} data-testid="segment-review-readonly">
      当前账号为只读成员：可查看片段版本、复核原因与确认历史，不能上传、复核、确认或恢复版本。
    </p>
  )
}

function PanelPolicy({ data }: { data: JmSegmentReviewsState | null }) {
  const silenceText = data
    ? `${data.policy.silence.noiseDb} dB / ${data.policy.silence.minDurationMs} ms（阈值与最短持续时间固定，不套用 CY 口播剪辑规则）`
    : '-40 dB / 1500 ms（不套用 CY 口播剪辑规则）'
  return (
    <div className={styles.policyBox} data-testid="segment-review-policy">
      <details>
        <summary>台词、音高与静音检测规则</summary>
        <p>静音检测使用即梦工作台长静音规则：{silenceText}。</p>
        <p>
          漏词判定在服务端用 OpenCC 统一繁简后对照参考台词与本段识别文本，并评估覆盖率、尾段完整性与长停顿。
        </p>
        <p>
          音高只在服务端对比音色参考与可用首段音区，明显偏差仅提示对比试听，不自动判定身份，也不会自动付费重做。
        </p>
      </details>
      <p className={styles.metaText}>{data?.policy.note}</p>
    </div>
  )
}

function modelsTextOf(models: SegmentReviewModels): string {
  const key = models.fileAsrProfileKey
  if (models.loading) return key === undefined ? '正在核对复核配置…' : '正在核对百炼转写授权…'
  if (models.error) return `语音模型加载失败：${models.error}`
  if (key !== undefined) {
    return models.transcribe
      ? `百炼转写：${models.transcribe.displayName}（${key}）`
      : `百炼转写档案（${key || '空键'}）不可用，请检查档案配置和授权。`
  }
  if (!models.transcribe || !models.analysis) {
    return '没有可用的语音复核模型，请先在模型设置中检查授权。'
  }
  return `复核模型：${models.transcribe.displayName}（${models.transcribe.profileKey}） · 语音分析：${models.analysis.displayName}（${models.analysis.profileKey}）`
}

function ModelsLine({ models, canWrite }: { models: SegmentReviewModels; canWrite: boolean }) {
  if (!canWrite) return null
  return (
    <p className={styles.metaText} data-testid="segment-review-models">
      {modelsTextOf(models)}
    </p>
  )
}

function NoticeLine({ notice }: { notice: SegmentReviewNotice | null }) {
  if (!notice) return null
  return (
    <div
      className={notice.tone === 'error' ? styles.noticeError : styles.noticeOk}
      data-testid="segment-review-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      <span>{notice.text}</span>
      {notice.hint ? <span data-testid="segment-review-error-hint">{notice.hint}</span> : null}
    </div>
  )
}

function GateSummary({ data }: { data: JmSegmentReviewsState }) {
  return (
    <section
      className={data.ready ? styles.gateReady : styles.gateBlocked}
      data-testid="segment-review-gate"
      data-ready={data.ready ? 'true' : 'false'}
      data-task-status={data.taskStatus}
    >
      <div className={styles.gateHead}>
        <h3>生成 / 合成放行状态</h3>
        <span className={styles.badge}>{TASK_STATUS_LABELS[data.taskStatus]}</span>
      </div>
      {data.ready ? (
        <p data-testid="segment-review-ready">
          全部片段已通过复核或人工确认，可以继续生成或合成；确认结论绑定对应片段版本。
        </p>
      ) : (
        <div data-testid="segment-review-blocked">
          <p>未确认异常不会静默放行：</p>
          <ul>
            {data.blockers.map((blocker, blockerIndex) => (
              <li
                key={`${blocker.code}-${blocker.segmentIndex ?? 'task'}-${blockerIndex}`}
                data-testid={`segment-blocker-${blockerIndex}`}
              >
                {blocker.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function PanelAlerts({ review }: { review: SegmentReviewState }) {
  return (
    <>
      {review.loading && !review.data ? (
        <p className={styles.metaText} data-testid="segment-review-loading">
          正在加载片段复核状态…
        </p>
      ) : null}
      {review.error ? (
        <div className={styles.noticeError} data-testid="segment-review-load-error" role="alert">
          <span>{review.error}</span>
          <button className={styles.smallButton} type="button" onClick={review.reload}>
            重试
          </button>
        </div>
      ) : null}
      {review.notice?.tone === 'ok' && (review.action !== null || review.loading) ? (
        <p className={styles.metaText} role="status">
          正在同步片段复核状态…
        </p>
      ) : (
        <NoticeLine notice={review.notice} />
      )}
    </>
  )
}

function segmentCardPropsOf(
  segment: JmSegmentReviewsState['segments'][number],
  panel: SegmentReviewPanelProps,
  review: SegmentReviewState,
  working: boolean,
  modelsReady: boolean,
): SegmentCardProps {
  const uploadProgress =
    review.upload?.index === segment.index
      ? { completed: review.upload.completed, total: review.upload.total }
      : null
  const preview =
    review.preview?.index === segment.index
      ? {
          versionId: review.preview.versionId,
          versionNumber: review.preview.versionNumber,
          url: review.preview.url,
        }
      : null
  return {
    segment,
    canWrite: panel.canWrite,
    working,
    modelsReady,
    action: review.action,
    uploadProgress,
    preview,
    confirmOpen:
      review.confirmFor?.index === segment.index && review.confirmFor.versionId === segment.activeVersionId,
    onBindTail: segment.index === 0 ? review.bindTail : null,
    onReview: () => review.review(segment.index),
    onUpload: (file) => review.uploadClip(segment.index, file),
    onOpenConfirm: () => review.openConfirm(segment.index),
    onCancelConfirm: review.cancelConfirm,
    onConfirm: () => review.confirm(segment.index),
    onRestore: (versionId) => review.restore(segment.index, versionId),
    onPreview: (versionId) => review.previewVersion(segment.index, versionId),
  }
}

type PanelDataProps = {
  data: JmSegmentReviewsState
  panel: SegmentReviewPanelProps
  review: SegmentReviewState
  working: boolean
  modelsReady: boolean
}

function PanelData({ data, panel, review, working, modelsReady }: PanelDataProps) {
  return (
    <>
      <GateSummary data={data} />
      {data.segments.length === 0 ? (
        <p className={styles.noticeBox} data-testid="segment-review-empty">
          任务还没有可复核片段，请先准备文案分段与生成结果。
        </p>
      ) : (
        <div className={styles.segmentList}>
          {data.segments.map((segment) => (
            <SegmentCard
              key={segment.index}
              {...segmentCardPropsOf(segment, panel, review, working, modelsReady)}
            />
          ))}
        </div>
      )}
    </>
  )
}

type PanelBodyProps = {
  panel: SegmentReviewPanelProps
  review: SegmentReviewState
  working: boolean
  modelsReady: boolean
}

function PanelBody({ panel, review, working, modelsReady }: PanelBodyProps) {
  return (
    <>
      <PanelPolicy data={review.data} />
      <ModelsLine models={review.models} canWrite={panel.canWrite} />
      <PanelAlerts review={review} />
      {review.data ? (
        <PanelData
          data={review.data}
          panel={panel}
          review={review}
          working={working}
          modelsReady={modelsReady}
        />
      ) : null}
    </>
  )
}

function modelsReadyOf(models: SegmentReviewModels): boolean {
  return (
    !models.loading &&
    models.error === null &&
    models.transcribe !== null &&
    (models.fileAsrProfileKey !== undefined || models.analysis !== null)
  )
}

type SegmentReviewPanelProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  onChanged: () => Promise<void> | void
}

export function SegmentReviewPanel(props: SegmentReviewPanelProps) {
  return (
    <TaskReviewPanel
      key={JSON.stringify([props.workspaceId, props.projectId, props.currentTask?.id])}
      {...props}
    />
  )
}

function TaskReviewPanel(props: SegmentReviewPanelProps) {
  const review = useSegmentReview({
    workspaceId: props.workspaceId,
    projectId: props.projectId,
    currentTask: props.currentTask,
    canWrite: props.canWrite,
    busy: props.busy,
    onChanged: props.onChanged,
  })
  const working = review.loading || props.busy || review.action !== null || review.upload !== null
  return (
    <div
      className={styles.panel}
      data-testid="segment-review-panel"
      data-can-write={props.canWrite ? 'true' : 'false'}
    >
      <SegmentScreen
        review={review}
        workspaceId={props.workspaceId}
        projectId={props.projectId}
        currentTask={props.currentTask}
      />
      <ReadonlyNote canWrite={props.canWrite} />
      {props.currentTask ? (
        <PanelBody
          panel={props}
          review={review}
          working={working}
          modelsReady={modelsReadyOf(review.models)}
        />
      ) : (
        <p className={styles.metaText} data-testid="segment-review-needs-task">
          请先保存或选择口播任务，再查看各片段复核状态。
        </p>
      )}
    </div>
  )
}
