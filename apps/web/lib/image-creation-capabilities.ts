import { fetchModelCapabilities } from './model-settings-client.ts'
import { imageCreationModelsBase } from './image-creation-http.ts'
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
