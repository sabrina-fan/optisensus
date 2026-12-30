import type { Dispatch, SetStateAction } from 'react'
import {
  confirmSegmentVersion,
  issueSegmentPreviewGrant,
  restoreSegmentVersion,
  reviewErrorInfo,
  startSegmentReview,
  uploadSegmentClip,
} from '../../../../../../lib/jm-review-client.ts'
import type {
  JmSegmentReviewsState,
  JmSegmentReviewPayload,
  JmSegmentReviewSegmentView,
  JmSegmentReviewView,
} from '../../../../../../lib/jm-review-types.ts'
import {
  buildMemberParameters,
  initialMemberValues,
  type ModelCapability,
} from '../../../../../../lib/model-settings-model.ts'
import { runAuthoringTask, type AuthoringScope } from './authoring-scope.ts'

export type SegmentReviewNotice = {
  tone: 'ok' | 'error'
  text: string
  hint?: string
}

export type SegmentUploadProgress = {
  index: number
  completed: number
  total: number
}

export type SegmentConfirmation = { index: number; versionId: string }

export type SegmentPreview = {
  index: number
  versionId: string
  versionNumber: number | null
  url: string
}

export type SegmentReviewModels = {
  fileAsrProfileKey?: string
  transcribe: ModelCapability | null
  analysis: ModelCapability | null
  loading: boolean
  error: string | null
}

export type SegmentReviewRuntime = {
  workspaceId: string
  projectId: string
  taskId: string
  scope: AuthoringScope
  canWrite: boolean
  busy: boolean
  data: JmSegmentReviewsState | null
  models: SegmentReviewModels
  action: string | null
  upload: SegmentUploadProgress | null
  onChanged: () => Promise<void> | void
  setData: Dispatch<SetStateAction<JmSegmentReviewsState | null>>
  setAction: (value: string | null) => void
  setNotice: (notice: SegmentReviewNotice | null) => void
  setUpload: (value: SegmentUploadProgress | null) => void
  setConfirmFor: Dispatch<SetStateAction<SegmentConfirmation | null>>
  setPreview: Dispatch<SetStateAction<SegmentPreview | null>>
}

const DEFAULT_PARAMETERS_ERROR = '语音转写模型默认参数不完整，请检查模型配置。'

function actionBlocked(runtime: SegmentReviewRuntime): boolean {
  return (
    !runtime.canWrite ||
    runtime.busy ||
    runtime.action !== null ||
    runtime.upload !== null ||
    runtime.scope.busy
  )
}

function defaultParametersOf(profile: ModelCapability): Record<string, unknown> | null {
  const built = buildMemberParameters(profile.parameters, initialMemberValues(profile.parameters))
  return built.ok ? built.value : null
}

function modelNoticeOf(models: SegmentReviewModels): string | null {
  if (models.loading) return '模型能力仍在加载，请稍候重试。'
  if (models.error) return `语音模型加载失败：${models.error}`
  if (models.fileAsrProfileKey === undefined && !models.analysis)
    return '没有可用的语音分析模型，请先在模型设置中检查授权。'
  return null
}

type ReviewPreparation = { payload: JmSegmentReviewPayload } | { notice: SegmentReviewNotice }

function reviewPreparationOf(models: SegmentReviewModels): ReviewPreparation {
  const problem = modelNoticeOf(models)
  if (problem !== null) return { notice: { tone: 'error', text: problem } }
  const transcribe = models.transcribe
  const analysis = models.fileAsrProfileKey === undefined ? models.analysis : null
  if (!transcribe) {
    return { notice: { tone: 'error', text: '没有可用的语音转写模型，请先在模型设置中检查授权。' } }
  }
  const parameters = defaultParametersOf(transcribe)
  if (parameters === null) {
    return { notice: { tone: 'error', text: DEFAULT_PARAMETERS_ERROR } }
  }
  return {
    payload: {
      modelProfileKey: transcribe.profileKey,
      modelParameters: parameters,
      ...(analysis && { analysisProfileKey: analysis.profileKey }),
    },
  }
}

function reviewResultOf(
  index: number,
  review: JmSegmentReviewView | null,
  segment: JmSegmentReviewSegmentView | undefined,
): { notice: SegmentReviewNotice; changed: boolean } {
  if (segment?.recovery === 'analysisRequired')
    return {
      notice: { tone: 'error', text: '转写已完成，语音分析尚未完成，请确认后再提交。' },
      changed: true,
    }
  if (
    !segment ||
    segment.recovery ||
    segment.state === 'reviewing' ||
    (!review && !['passed', 'confirmed'].includes(segment.state))
  ) {
    return { notice: { tone: 'error', text: '复核结果待核对，请稍后找回原单。' }, changed: true }
  }
  if (review === null) {
    return {
      notice: { tone: 'ok', text: `第${index + 1}段已通过复核，无需重复提交。` },
      changed: false,
    }
  }
  if (review.status === 'passed') {
    return {
      notice: {
        tone: 'ok',
        text: `第${index + 1}段本地初筛通过，仍建议试听检查口型与音色。`,
      },
      changed: true,
    }
  }
  return {
    notice: { tone: 'error', text: `第${index + 1}段需要人工试听复核：请试听本段并确认台词完整。` },
    changed: true,
  }
}

export function openConfirmAction(runtime: SegmentReviewRuntime, index: number): void {
  if (actionBlocked(runtime)) return
  const versionId = runtime.data?.segments[index]?.activeVersionId
  if (versionId && runtime.data?.taskId === runtime.taskId) runtime.setConfirmFor({ index, versionId })
}

function prepareSegment(runtime: SegmentReviewRuntime, index: number): ReviewPreparation {
  const segment = runtime.data?.segments[index]
  if (!segment || runtime.data?.taskId !== runtime.taskId)
    return { notice: { tone: 'error', text: '任务已变化，请刷新核对。' } }
  if (!segment.recovery && segment.state !== 'reviewing') return reviewPreparationOf(runtime.models)
  return prepareRecovery(segment)
}

function prepareRecovery(segment: JmSegmentReviewSegmentView): ReviewPreparation {
  const original = segment.latestReview
  if (
    !original ||
    original.versionId !== segment.activeVersionId ||
    (segment.recovery !== 'pending' && segment.recovery !== 'analysisRequired')
  )
    return { notice: { tone: 'error', text: '无法核实复核原单，请联系发起人核对。' } }
  return {
    payload: {
      resumeReviewId: original.reviewId,
      ...(segment.recovery === 'analysisRequired' && { retryAnalysis: true }),
      modelProfileKey: original.profileKey,
      modelParameters: original.parameters,
      ...(original.analysisProfileKey !== 'local/ffmpeg' && {
        analysisProfileKey: original.analysisProfileKey,
      }),
    },
  }
}

export async function runReviewAction(runtime: SegmentReviewRuntime, index: number): Promise<void> {
  if (actionBlocked(runtime)) return
  const prepared = prepareSegment(runtime, index)
  if ('notice' in prepared) {
    runtime.setNotice(prepared.notice)
    return
  }
  await runAuthoringTask({
    scope: runtime.scope,
    key: `review-${index}`,
    exclusive: true,
    start: () => {
      runtime.setAction(`review-${index}`)
      runtime.setNotice(null)
    },
    work: async () => {
      const result = await startSegmentReview(
        runtime.workspaceId,
        runtime.projectId,
        runtime.taskId,
        index,
        prepared.payload,
      )
      if (result.state.taskId !== runtime.taskId) throw new Error('复核响应与当前任务不符。')
      return result
    },
    success: async (result, lease) => {
      runtime.setData(result.state)
      const segment = result.state.segments[index]
      const outcome = reviewResultOf(index, result.review, segment)
      runtime.setNotice(outcome.notice)
      if (outcome.changed) await runtime.onChanged()
      if (runtime.scope.isActive(lease)) runtime.setConfirmFor(null)
    },
    failure: (cause) => {
      const info = reviewErrorInfo(cause)
      runtime.setNotice({ tone: 'error', text: `第${index + 1}段复核失败：${info.message}` })
    },
    finish: () => runtime.setAction(null),
  })
}

export async function runConfirmAction(
  runtime: SegmentReviewRuntime,
  target: SegmentConfirmation,
): Promise<void> {
  const { index, versionId } = target
  if (actionBlocked(runtime) || runtime.data?.segments[index]?.activeVersionId !== versionId) return
  await runAuthoringTask({
    scope: runtime.scope,
    key: `confirm-${index}`,
    exclusive: true,
    start: () => {
      runtime.setAction(`confirm-${index}`)
      runtime.setNotice(null)
    },
    work: () =>
      confirmSegmentVersion(runtime.workspaceId, runtime.projectId, runtime.taskId, index, versionId),
    success: async (state) => {
      runtime.setData(state)
      runtime.setConfirmFor(null)
      runtime.setNotice({
        tone: 'ok',
        text: `已记录第${index + 1}段试听确认，绑定当前片段版本。`,
      })
      await runtime.onChanged()
    },
    failure: async (cause) => {
      const info = reviewErrorInfo(cause)
      runtime.setNotice({ tone: 'error', text: `第${index + 1}段确认失败：${info.message}` })
      if (info.code === 'JM_TASK_CONFLICT' || info.code === 'JM_SEGMENT_VERSION_NOT_FOUND') {
        runtime.setConfirmFor(null)
        await runtime.onChanged()
      }
    },
    finish: () => runtime.setAction(null),
  })
}

function uploadFailureNotice(error: unknown): SegmentReviewNotice {
  const info = reviewErrorInfo(error)
  const preserves =
    info.code === 'JM_SEGMENT_MEDIA_INVALID' ||
    info.code === 'JM_UPLOAD_DIGEST_MISMATCH' ||
    info.code === 'JM_UPLOAD_FORMAT_UNSUPPORTED' ||
    info.code === 'JM_UPLOAD_TOO_LARGE'
  return {
    tone: 'error',
    text: info.message,
    ...(preserves ? { hint: '已保留原片段版本与已有试听确认，请重新选择可正常解码的视频。' } : {}),
  }
}

export async function runUploadAction(
  runtime: SegmentReviewRuntime,
  index: number,
  file: File,
): Promise<void> {
  if (actionBlocked(runtime)) return
  await runAuthoringTask({
    scope: runtime.scope,
    key: `upload-${index}`,
    exclusive: true,
    start: () => {
      runtime.setAction(`upload-${index}`)
      runtime.setUpload({ index, completed: 0, total: 0 })
      runtime.setNotice(null)
    },
    work: (lease) =>
      uploadSegmentClip({
        workspaceId: runtime.workspaceId,
        projectId: runtime.projectId,
        taskId: runtime.taskId,
        index,
        file,
        onProgress: (completed, total) => {
          if (runtime.scope.isActive(lease)) runtime.setUpload({ index, completed, total })
        },
      }),
    success: async (state) => {
      runtime.setData(state)
      runtime.setConfirmFor((current) => (current?.index === index ? null : current))
      runtime.setPreview((current) => (current?.index === index ? null : current))
      const versionNumber = state.segments[index]?.versionNumber
      runtime.setNotice({
        tone: 'ok',
        text: `第${index + 1}段已导入新片段${versionNumber ? `（v${versionNumber}）` : ''}，请重新复核并试听确认。`,
      })
      await runtime.onChanged()
    },
    failure: (cause) => runtime.setNotice(uploadFailureNotice(cause)),
    finish: () => {
      runtime.setUpload(null)
      runtime.setAction(null)
    },
  })
}

export async function runRestoreAction(
  runtime: SegmentReviewRuntime,
  index: number,
  versionId: string,
): Promise<void> {
  if (actionBlocked(runtime)) return
  await runAuthoringTask({
    scope: runtime.scope,
    key: `restore-${index}`,
    exclusive: true,
    start: () => {
      runtime.setAction(`restore-${index}`)
      runtime.setNotice(null)
    },
    work: () =>
      restoreSegmentVersion(runtime.workspaceId, runtime.projectId, runtime.taskId, index, versionId),
    success: async (state) => {
      runtime.setData(state)
      runtime.setConfirmFor((current) => (current?.index === index ? null : current))
      runtime.setPreview((current) => (current?.index === index ? null : current))
      const versionNumber = state.segments[index]?.versionNumber
      runtime.setNotice({
        tone: 'ok',
        text: `第${index + 1}段已恢复历史版本${versionNumber ? ` v${versionNumber}` : ''}，复核与确认历史仍保留。`,
      })
      await runtime.onChanged()
    },
    failure: (cause) => {
      const info = reviewErrorInfo(cause)
      runtime.setNotice({ tone: 'error', text: `第${index + 1}段恢复失败：${info.message}` })
    },
    finish: () => runtime.setAction(null),
  })
}

export async function runPreviewAction(
  runtime: SegmentReviewRuntime,
  index: number,
  versionId?: string,
): Promise<void> {
  if (runtime.action !== null || runtime.upload !== null || runtime.scope.busy) return
  const segment = runtime.data?.segments[index]
  if (!segment) return
  const targetId = versionId ?? segment.activeVersionId
  if (!targetId) return
  await runAuthoringTask({
    scope: runtime.scope,
    key: `preview-${index}`,
    exclusive: true,
    start: () => {
      runtime.setAction(`preview-${index}`)
      runtime.setNotice(null)
    },
    work: () =>
      issueSegmentPreviewGrant(runtime.workspaceId, runtime.projectId, runtime.taskId, index, targetId),
    success: (grant) => {
      const version = segment.versions.find((entry) => entry.versionId === targetId)
      runtime.setConfirmFor(null)
      runtime.setPreview({
        index,
        versionId: targetId,
        versionNumber: version?.versionNumber ?? null,
        url: grant.url,
      })
    },
    failure: (cause) => {
      const info = reviewErrorInfo(cause)
      runtime.setNotice({ tone: 'error', text: `第${index + 1}段试听授权失败：${info.message}` })
    },
    finish: () => runtime.setAction(null),
  })
}
