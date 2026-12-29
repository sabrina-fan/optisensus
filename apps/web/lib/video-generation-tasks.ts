import type { ModelCapability, ModelInvocation } from './model-settings-model.ts'
import type {
  VideoGenerationRequestBody,
  VideoGenerationResult,
  VideoSubmitResult,
  VideoTaskError,
  VideoTaskRecord,
  VideoTaskStatus,
} from './video-generation-types.ts'

export {
  parseVideoGenerationOutput,
  parseVideoRegistrations,
  parseVideoTasks,
} from './video-generation-task-parse.ts'

export function videoTasksStorageKey(workspaceId: string, projectId: string): string {
  return `optisensus.ic.video.tasks.v1:${workspaceId}:${projectId}`
}

export function videoAccountTasksKey(
  accountId: string,
  workspaceId: string,
  workbench: 'ic' | 'cy',
  projectId: string,
) {
  return 'optisensus.video.tasks.v2:' + JSON.stringify([accountId, workspaceId, workbench, projectId])
}

export function newVideoIdempotencyKey(): string {
  return `vid-${globalThis.crypto.randomUUID()}`
}

function newVideoTaskId(): string {
  return `task-${globalThis.crypto.randomUUID()}`
}

export function serializeVideoTasks(tasks: readonly VideoTaskRecord[]): string {
  return JSON.stringify(tasks.map((task) => ({ ...task, fee: undefined })))
}

export function createSubmittingTask(input: {
  request: VideoGenerationRequestBody
  provider?: string
  profileDisplayName: string
  now: string
  id?: string
}): VideoTaskRecord {
  return {
    id: input.id ?? newVideoTaskId(),
    idempotencyKey: input.request.idempotencyKey,
    createdAt: input.now,
    updatedAt: input.now,
    status: 'submitting',
    ...(input.provider ? { provider: input.provider } : {}),
    profileDisplayName: input.profileDisplayName,
    request: input.request,
    replayed: false,
    invocation: null,
    generation: null,
    registered: [],
    error: null,
  }
}

export function jimengIssue(invocation: ModelInvocation) {
  if (invocation.provider !== 'jimeng') return
  if (invocation.status === 'unknown' || invocation.status === 'interrupted')
    return { code: 'JIMENG_UNKNOWN', message: '结果不明，需人工确认。请查询原单，勿重复提交或切换模型。' }
  if (invocation.error?.code === 'JIMENG_NEED_LOGIN')
    return { code: invocation.error.code, message: '等待本机重新登录，请查询原单。' }
  if (invocation.error?.code === 'JIMENG_VIDEO_UNAVAILABLE')
    return { code: invocation.error.code, message: '等待取片或归档，请查询原单。' }
  return undefined
}
function statusOfInvocation(invocation: ModelInvocation): VideoTaskStatus {
  if (jimengIssue(invocation)) return 'pending'
  const { status } = invocation
  if (status === 'succeeded') return 'succeeded'
  if (status === 'cancelled') return 'cancelled'
  if (status === 'failed' || status === 'interrupted' || status === 'unknown') return 'failed'
  return 'pending'
}

const INVOCATION_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  MODEL_GENERATION_OUTPUT_INVALID: '模型生成结果无效，未归档产物',
  MODEL_GENERATION_COMBINATION_UNSUPPORTED: '模型不支持该生成参数组合',
  MODEL_INVALID_PARAMETERS: '模型参数不合法',
  MODEL_PROVIDER_FAILED: '模型供应商生成失败',
  MODEL_PROVIDER_TIMEOUT: '模型供应商生成超时',
  MODEL_INVOCATION_CANCELLED: '生成任务已取消',
}

function taskErrorOfInvocation(error: ModelInvocation['error']): VideoTaskError | null {
  if (error === null) return null
  return {
    code: error.code,
    message: INVOCATION_ERROR_MESSAGES[error.code] ?? error.code,
  }
}

export function applyVideoSubmitResult(
  task: VideoTaskRecord,
  result: VideoSubmitResult,
  now: string,
): VideoTaskRecord {
  return {
    ...task,
    status: statusOfInvocation(result.invocation),
    replayed: result.replayed,
    invocation: result.invocation,
    ...(result.fee && { fee: result.fee }),
    generation: result.generation,
    registered: result.registered,
    error: jimengIssue(result.invocation) ?? taskErrorOfInvocation(result.invocation.error),
    updatedAt: now,
  }
}

export type VideoFailureInfo = VideoTaskError & { status?: number }

function videoFailureRecoverable(error: VideoFailureInfo): boolean {
  if (
    error.code === 'VIDEO_SERVICE_UNAVAILABLE' ||
    error.code === 'PLATFORM_UNAVAILABLE' ||
    error.code === 'PLATFORM_RESPONSE_INVALID'
  ) {
    return true
  }
  const status = error.status
  return status === undefined || status === 0 || status >= 500
}

export function applyVideoSubmitFailure(
  task: VideoTaskRecord,
  error: VideoFailureInfo,
  now: string,
): VideoTaskRecord {
  return {
    ...task,
    status:
      videoFailureRecoverable(error) ||
      (task.provider === 'jimeng' && error.status !== undefined && error.status < 400)
        ? 'recovering'
        : 'failed',
    error: { code: error.code, message: error.message },
    updatedAt: now,
  }
}

export function applyVideoCollectResult(
  task: VideoTaskRecord,
  result: VideoGenerationResult,
  now: string,
): VideoTaskRecord {
  return {
    ...task,
    status: statusOfInvocation(result.invocation),
    invocation: result.invocation,
    ...(result.fee && { fee: result.fee }),
    generation: result.generation,
    registered: result.registered,
    error: jimengIssue(result.invocation) ?? taskErrorOfInvocation(result.invocation.error),
    updatedAt: now,
  }
}

export function applyVideoCollectFailure(
  task: VideoTaskRecord,
  error: VideoFailureInfo,
  now: string,
): VideoTaskRecord {
  const definitive =
    error.status !== undefined && error.status >= 400 && error.status < 500 && error.status !== 429
  return {
    ...task,
    status: definitive && task.invocation?.provider !== 'jimeng' ? 'failed' : task.status,
    error: { code: error.code, message: error.message },
    updatedAt: now,
  }
}

export function pollingVideoTasks(tasks: readonly VideoTaskRecord[]): VideoTaskRecord[] {
  return tasks.filter(
    (task) =>
      task.status === 'pending' && task.invocation !== null && task.invocation.invocationId.length > 0,
  )
}

export function recoverableVideoTasks(tasks: readonly VideoTaskRecord[]): VideoTaskRecord[] {
  return tasks.filter(
    (task) => task.invocation === null && (task.status === 'recovering' || task.status === 'submitting'),
  )
}

// 升级前的缓存只有档案、模型和版本，必须完整匹配才能补记供应商。
export function identifyOriginalProvider(task: VideoTaskRecord, models: readonly ModelCapability[]) {
  const { expectedModel, profileKey } = task.request
  if (task.provider || task.invocation || !expectedModel) return task
  const original = models.find(
    (m) =>
      m.profileKey === profileKey &&
      m.purpose === task.request.purpose &&
      m.modelId === expectedModel.modelId &&
      m.configVersion === expectedModel.configVersion,
  )
  return original?.provider === 'jimeng' ? { ...task, provider: original.provider } : task
}

export function needsOriginalOrder(task: VideoTaskRecord) {
  if (task.invocation)
    return (
      task.invocation.provider === 'jimeng' && ['unknown', 'interrupted'].includes(task.invocation.status)
    )
  return task.provider === 'jimeng' && (task.status === 'submitting' || task.status === 'recovering')
}

export function retryVideoTask(
  task: VideoTaskRecord,
  now: string,
  idempotencyKey = newVideoIdempotencyKey(),
  id = newVideoTaskId(),
): VideoTaskRecord {
  if (needsOriginalOrder(task) || (task.invocation && jimengIssue(task.invocation)))
    throw new Error('请查询原单，勿重复提交')
  return createSubmittingTask({
    request: { ...task.request, idempotencyKey },
    ...(task.provider ? { provider: task.provider } : {}),
    profileDisplayName: task.profileDisplayName,
    now,
    id,
  })
}
