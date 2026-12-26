import { fetchModelCapabilities } from './model-settings-client.ts'
import { asRecord } from './identity-client.ts'
import { parseCapabilitiesEnvelope } from './model-settings-model.ts'
import { imageCreationModelsBase, requestImageJson } from './image-creation-http.ts'
import type { ImageCreationError, ImageCreationApiResult } from './image-creation-types.ts'
import type { ModelCapability } from './model-settings-types.ts'

function capabilityError(cause: unknown): ImageCreationError {
  if (cause instanceof Error) {
    const record = cause as Error & { code?: unknown }
    return {
      code: typeof record.code === 'string' ? record.code : 'IMAGE_CAPABILITIES_FAILED',
      message: cause.message || '图片模型能力加载失败，请稍后重试',
    }
  }
  return { code: 'IMAGE_CAPABILITIES_FAILED', message: '图片模型能力加载失败，请稍后重试' }
}

export async function fetchImageCapabilities(
  workspaceId: string,
): Promise<ImageCreationApiResult<ModelCapability[]>> {
  try {
    const capabilities = await fetchModelCapabilities(imageCreationModelsBase(workspaceId), 'media.generate')
    return { ok: true, value: capabilities }
  } catch (cause) {
    return { ok: false, kind: 'rejected', error: capabilityError(cause) }
  }
}

export type ImageProfile = ModelCapability & { singleImage?: boolean }

// 通用模型视图不保留 generation。仅明确声明单图上限的图片档案允许分单。
function singleImage(profile: ModelCapability, raw: unknown) {
  const generation = asRecord(asRecord(raw)?.generation)
  if (generation)
    return generation.maxCount === 1 && Array.isArray(generation.kinds) && generation.kinds.includes('image')
  const limits = profile.capabilities.filter((item) => item.startsWith('generation.max_count.'))
  return limits.length === 1 && limits[0] === 'generation.max_count.1'
}

export async function fetchImageCreationProfiles(
  workspaceId: string,
): Promise<ImageCreationApiResult<ImageProfile[]>> {
  const response = await requestImageJson(
    imageCreationModelsBase(workspaceId) + '/capabilities?purpose=media.generate',
    {},
    '图片模型能力加载失败',
  )
  if (!response.ok) return response
  const profiles = parseCapabilitiesEnvelope(response.payload)
  const raw = response.payload.profiles
  if (!profiles || !Array.isArray(raw))
    return {
      ok: false,
      kind: 'uncertain',
      error: { code: 'IMAGE_RESPONSE_INVALID', message: '图片模型能力响应异常' },
    }
  return {
    ok: true,
    value: profiles.map((profile, index) => ({ ...profile, singleImage: singleImage(profile, raw[index]) })),
  }
}
