import type { ModelInvocation } from './model-settings-types.ts'
import { buildImageGenerationBody } from './image-creation-model.ts'
import {
  parseImageAssetsEnvelope,
  parseImageGenerationEnvelope,
  parseImageProjectsEnvelope,
  type ParsedImageEnvelope,
} from './image-creation-parse.ts'
import {
  imageCreationProjectBase,
  imageCreationProjectsPath,
  requestImageJson,
} from './image-creation-http.ts'
import type {
  ImageCreationAsset,
  ImageCreationError,
  ImageCreationGeneration,
  ImageCreationProjectOption,
  ImageCreationRequest,
  ImageCreationTask,
  ImageCreationTaskStatus,
  ImageCreationUsage,
} from './image-creation-types.ts'

type ImageRequestError = { ok: false; kind: 'rejected' | 'uncertain'; error: ImageCreationError }

const INVOCATION_ERROR_MESSAGES: Record<string, string> = {
  MODEL_GENERATION_OUTPUT_INVALID: '模型返回的图片结果异常，未归档任何产物',
  MODEL_GENERATION_UNSUPPORTED: '当前模型配置不支持该图片生成请求',
  MODEL_GENERATION_COMBINATION_UNSUPPORTED: '当前模型不支持所选比例、数量或参考图组合',
  PLATFORM_RESPONSE_INVALID: '中台响应异常，请稍后重试',
}

function invocationFailure(invocation: ModelInvocation): ImageCreationError {
  const code = invocation.error?.code ?? 'IMAGE_GENERATION_FAILED'
  return {
    code,
    message: INVOCATION_ERROR_MESSAGES[code] ?? `模型生成失败（${code}），未归档产物`,
  }
}

export async function fetchImageProjects(
  workspaceId: string,
): Promise<{ ok: true; projects: ImageCreationProjectOption[] } | ImageRequestError> {
  const reply = await requestImageJson(
    imageCreationProjectsPath(workspaceId),
    {},
    '项目列表加载失败，请稍后重试',
  )
  if (!reply.ok) return reply
  const projects = parseImageProjectsEnvelope(reply.payload)
  if (!projects) {
    return {
      ok: false,
      kind: 'uncertain',
      error: { code: 'IMAGE_RESPONSE_INVALID', message: '项目列表响应异常' },
    }
  }
  return { ok: true, projects }
}

export async function fetchImageAssets(
  workspaceId: string,
  projectId: string,
): Promise<{ ok: true; assets: ImageCreationAsset[] } | ImageRequestError> {
  const reply = await requestImageJson(
    `${imageCreationProjectBase(workspaceId, projectId)}/assets`,
    {},
    '素材列表加载失败，请稍后重试',
  )
  if (!reply.ok) return reply
  const assets = parseImageAssetsEnvelope(reply.payload)
  if (!assets) {
    return {
      ok: false,
      kind: 'uncertain',
      error: { code: 'IMAGE_RESPONSE_INVALID', message: '素材列表响应异常' },
    }
  }
  return { ok: true, assets }
}

function usageOf(invocation: ModelInvocation): ImageCreationUsage | null {
  return invocation.usage === null ? null : { ...invocation.usage }
}

type TaskResultParts = {
  generation?: ImageCreationGeneration
  error?: ImageCreationError
}

function taskFromEnvelope(
  base: Pick<ImageCreationTask, 'id' | 'idempotencyKey' | 'createdAt' | 'updatedAt' | 'snapshot'>,
  envelope: ParsedImageEnvelope,
): ImageCreationTask {
  const invocation = envelope.invocation
  const status: ImageCreationTaskStatus =
    invocation.status === 'succeeded'
      ? 'succeeded'
      : invocation.status === 'pending' ||
          invocation.status === 'running' ||
          (base.snapshot.configVersion !== undefined && invocation.status === 'unknown')
        ? 'pending'
        : 'failed'
  const parts: TaskResultParts =
    status === 'succeeded'
      ? { generation: envelope.generation! }
      : status === 'failed'
        ? { error: invocationFailure(invocation) }
        : {}
  return {
    ...base,
    status,
    registered: envelope.registered,
    invocationId: invocation.invocationId,
    invocation,
    usage: usageOf(invocation),
    replayed: envelope.replayed,
    ...parts,
  }
}

function failedTask(
  base: Pick<ImageCreationTask, 'id' | 'idempotencyKey' | 'createdAt' | 'updatedAt' | 'snapshot'>,
  error: ImageCreationError,
  status: 'failed' | 'uncertain' = 'failed',
): ImageCreationTask {
  return { ...base, status, error, registered: [] }
}

export type SubmitGenerationInput = {
  workspaceId: string
  projectId: string
  taskId: string
  idempotencyKey: string
  snapshot: ImageCreationRequest
  createdAt?: string
}

export async function submitImageGeneration(
  input: SubmitGenerationInput,
): Promise<{ task: ImageCreationTask }> {
  const now = new Date().toISOString()
  const base = {
    id: input.taskId,
    idempotencyKey: input.idempotencyKey,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
    snapshot: input.snapshot,
  }
  const reply = await requestImageJson(
    `${imageCreationProjectBase(input.workspaceId, input.projectId)}/models/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildImageGenerationBody(input.snapshot, input.idempotencyKey)),
    },
    '图片生成请求失败，请稍后重试',
  )
  if (!reply.ok) {
    const uncertain =
      reply.kind === 'uncertain' || (input.snapshot.configVersion !== undefined && (reply.status ?? 0) >= 500)
    return { task: failedTask(base, reply.error, uncertain ? 'uncertain' : 'failed') }
  }
  const envelope = parseImageGenerationEnvelope(reply.payload, input.snapshot.count)
  if (!envelope || !matchesEdit(input.snapshot, envelope.invocation)) {
    return {
      task: failedTask(
        base,
        {
          code: 'IMAGE_RESPONSE_INVALID',
          message: '生成响应与请求或归档不一致，未确认成功',
        },
        input.snapshot.configVersion === undefined ? 'failed' : 'uncertain',
      ),
    }
  }
  return { task: taskFromEnvelope(base, envelope) }
}

export type CollectGenerationInput = {
  workspaceId: string
  projectId: string
  task: ImageCreationTask
}

export async function collectImageGeneration(
  input: CollectGenerationInput,
): Promise<{ ok: true; task: ImageCreationTask } | ImageRequestError> {
  const { task } = input
  const invocationId = task.invocationId ?? ''
  const suffix = encodeURIComponent(invocationId)
  const query = `?kind=image&count=${task.snapshot.count}`
  const reply = await requestImageJson(
    `${imageCreationProjectBase(input.workspaceId, input.projectId)}/models/generate/${suffix}${query}`,
    {},
    '查询生成结果失败，请稍后重试',
  )
  if (!reply.ok) return reply
  const envelope = parseImageGenerationEnvelope(reply.payload, task.snapshot.count, 'collect')
  if (
    task.snapshot.configVersion !== undefined &&
    (!envelope ||
      envelope.invocation.invocationId !== invocationId ||
      !matchesEdit(task.snapshot, envelope.invocation))
  ) {
    return {
      ok: false,
      kind: 'uncertain',
      error: { code: 'IMAGE_RESPONSE_INVALID', message: '查单结果与原任务不匹配，请重新查询' },
    }
  }
  const base = {
    id: task.id,
    idempotencyKey: task.idempotencyKey,
    createdAt: task.createdAt,
    updatedAt: new Date().toISOString(),
    snapshot: task.snapshot,
  }
  if (!envelope) {
    return {
      ok: true,
      task: failedTask(base, {
        code: 'IMAGE_RESPONSE_INVALID',
        message: '实际结果张数或归档与请求不一致，已阻止归档',
      }),
    }
  }
  return { ok: true, task: taskFromEnvelope(base, envelope) }
}

function matchesEdit(snapshot: ImageCreationRequest, invocation: ModelInvocation) {
  return (
    snapshot.configVersion === undefined ||
    (snapshot.configVersion === invocation.configVersion &&
      (snapshot.modelId === undefined || snapshot.modelId === invocation.modelId) &&
      snapshot.profileKey === invocation.profileKey &&
      invocation.purpose === 'media.generate')
  )
}

// 只查使用独立路径。禁止重定向到旧的提交接口，也不把查无当作可重试的失败单。
export async function lookupImagePart(workspaceId: string, projectId: string, body: Record<string, unknown>) {
  const path = imageCreationProjectBase(workspaceId, projectId) + '/models/generate/recover'
  const reply = await requestImageJson(path, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const envelope =
    reply.ok && reply.status === 200 ? parseImageGenerationEnvelope(reply.payload, 1) : undefined
  if (!envelope?.replayed) throw new Error('未取得任务号，请核对原单和授权。未提交新的生成请求。')
  return envelope
}

export async function lookupImageTask(workspaceId: string, projectId: string, task: ImageCreationTask) {
  const { snapshot, id, idempotencyKey, createdAt } = task
  if (
    (!snapshot.split && !snapshot.lookupOnly) ||
    !snapshot.modelId ||
    !snapshot.configVersion ||
    snapshot.count !== 1
  )
    throw new Error('无法核对图片请求，未提交生成')
  const envelope = await lookupImagePart(
    workspaceId,
    projectId,
    buildImageGenerationBody(snapshot, idempotencyKey),
  )
  if (!matchesEdit(snapshot, envelope.invocation)) throw new Error('模型或版本不匹配，未提交生成')
  return taskFromEnvelope(
    { snapshot, id, idempotencyKey, createdAt, updatedAt: new Date().toISOString() },
    envelope,
  )
}
