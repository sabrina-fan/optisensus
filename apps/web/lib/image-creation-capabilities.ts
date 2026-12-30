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

export type ImageProfile = ModelCapability & {
  imageLimit?: number | undefined
  referenceLimit?: number | undefined
}

function referenceLimit(raw: unknown) {
  const generation = asRecord(asRecord(raw)?.generation)
  if (!generation) return undefined
  const { referenceRoles, maxReferences } = generation
  if (!Array.isArray(referenceRoles) || !referenceRoles.includes('reference')) return 0
  return typeof maxReferences === 'number' && Number.isSafeInteger(maxReferences) && maxReferences > 0
    ? maxReferences
    : 0
}

export function activeImageProfile(profile: ImageProfile | undefined): profile is ImageProfile {
  if (!profile) return false
  const { authorized, state, expiresAt } = profile.authorization
  return (
    profile.available &&
    authorized &&
    state === 'active' &&
    (expiresAt === null || Date.parse(expiresAt) > Date.now())
  )
}

function imageLimit(profile: ModelCapability, raw: unknown): number | undefined {
  const prefix = 'generation.max_count.'
  const limits = profile.capabilities.filter((item) => item.startsWith(prefix))
  const token = limits[0]?.slice(prefix.length)
  if (limits.length > 1 || (token !== undefined && !/^(?:[1-9]|10)$/u.test(token))) return
  const value = asRecord(raw)?.generation
  if (value === undefined) return token === undefined ? undefined : Number(token)
  const limit = publishedLimit(value)
  return token && Number(token) !== limit ? undefined : limit
}

function publishedLimit(value: unknown) {
  const generation = asRecord(value)
  if (!Array.isArray(generation?.kinds) || !generation.kinds.includes('image')) return
  const limit = generation.maxCount
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 10) return
  return limit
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
    value: profiles.map((profile, index) => ({
      ...profile,
      referenceLimit: referenceLimit(raw[index]),
      imageLimit: profile.capabilities.includes('generation.image')
        ? imageLimit(profile, raw[index])
        : undefined,
    })),
  }
}
