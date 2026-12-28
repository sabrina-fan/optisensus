import { prefixedPrompt } from './ic-generation-prompt.ts'
import { panoramaPrompt } from './camera/panorama-prompt.ts'
import { applyCameraPrompt } from './camera/camera-control.ts'
import type { ModelCapability, ModelParameterField } from './model-settings-types.ts'
import type {
  ImageCreationAsset,
  ImageCreationDraft,
  ImageCreationError,
  ImageCreationRequest,
  ImageCreationValidation,
} from './image-creation-types.ts'

export const IMAGE_CREATION_MAX_COUNT = 10
const IMAGE_CREATION_MAX_REFERENCES = 8
const IMAGE_CREATION_PURPOSE = 'media.generate'
const IMAGE_CREATION_CAPABILITY = 'generation.image'

export const IMAGE_ASPECT_RATIOS = [
  { value: '1:1', label: '1:1 方形' },
  { value: '4:3', label: '4:3 横图' },
  { value: '3:4', label: '3:4 竖图' },
  { value: '16:9', label: '16:9 宽屏' },
  { value: '9:16', label: '9:16 竖屏' },
  { value: '3:2', label: '3:2 横图' },
  { value: '2:3', label: '2:3 竖图' },
  { value: '21:9', label: '21:9 宽银幕' },
] as const

const RATIO_VALUES: readonly string[] = IMAGE_ASPECT_RATIOS.map((item) => item.value)
const COUNT_PATTERN = /^(?:[1-9]|10)$/u

export function emptyImageCreationDraft(): ImageCreationDraft {
  return { prompt: '', profileKey: '', aspectRatio: '1:1', countInput: '1', references: [] }
}

export function parseImageCount(input: string): number | undefined {
  const trimmed = input.trim()
  if (!COUNT_PATTERN.test(trimmed)) return undefined
  return Number(trimmed)
}

export function imageGenerationProfiles(capabilities: readonly ModelCapability[]): ModelCapability[] {
  return capabilities.filter(
    (profile) =>
      profile.purpose === IMAGE_CREATION_PURPOSE && profile.capabilities.includes(IMAGE_CREATION_CAPABILITY),
  )
}

function validatePromptField(
  prompt: string,
  field: ModelParameterField | undefined,
): ImageCreationError | undefined {
  if (prompt.length === 0) {
    return { code: 'IMAGE_PROMPT_REQUIRED', message: '请输入生图提示词' }
  }
  if (field === undefined || field.type !== 'string') {
    return {
      code: 'IMAGE_MODEL_PROMPT_UNSUPPORTED',
      message: '当前模型未声明字符串提示词参数 prompt，无法保留提示词',
    }
  }
  if (field.minLength !== undefined && prompt.length < field.minLength) {
    return { code: 'IMAGE_PROMPT_INVALID', message: `提示词至少 ${field.minLength} 个字符` }
  }
  if (field.maxLength !== undefined && prompt.length > field.maxLength) {
    return { code: 'IMAGE_PROMPT_INVALID', message: `提示词最多 ${field.maxLength} 个字符` }
  }
  return undefined
}

function validateModel(
  draft: ImageCreationDraft,
  capabilities: readonly ModelCapability[],
): { profile?: ModelCapability; error?: ImageCreationError } {
  const profiles = imageGenerationProfiles(capabilities)
  const profile = profiles.find((item) => item.profileKey === draft.profileKey)
  if (profile === undefined) {
    return { error: { code: 'IMAGE_MODEL_UNAVAILABLE', message: '请选择可用的图片生成模型' } }
  }
  if (!profile.available) {
    const reason = profile.unavailableReason ?? '授权或配置不可用'
    return { error: { code: 'IMAGE_MODEL_UNAVAILABLE', message: `模型当前不可用：${reason}` } }
  }
  return { profile }
}

function validateReferences(
  draft: ImageCreationDraft,
  assets: readonly ImageCreationAsset[],
): ImageCreationError | undefined {
  if (draft.references.length > IMAGE_CREATION_MAX_REFERENCES) {
    return {
      code: 'IMAGE_TOO_MANY_REFERENCES',
      message: `参考图最多 ${IMAGE_CREATION_MAX_REFERENCES} 张`,
    }
  }
  for (const reference of draft.references) {
    const asset = assets.find((item) => item.id === reference.assetId)
    if (asset === undefined || asset.versionId !== reference.versionId) {
      return {
        code: 'IMAGE_UNAUTHORIZED_REFERENCE',
        message: '参考图不属于当前项目或版本已失效，已阻止派发',
      }
    }
    if (!asset.contentType.startsWith('image/')) {
      return { code: 'IMAGE_REFERENCE_TYPE_INVALID', message: '仅图片素材可作为生图参考图' }
    }
  }
  return undefined
}

function validateOptions(draft: ImageCreationDraft): {
  value?: { count: number; aspectRatio: string }
  error?: ImageCreationError
} {
  const count = parseImageCount(draft.countInput)
  if (count === undefined) {
    return { error: { code: 'IMAGE_INVALID_COUNT', message: '数量必须为 1 到 10 的整数' } }
  }
  if (!RATIO_VALUES.includes(draft.aspectRatio)) {
    return { error: { code: 'IMAGE_INVALID_RATIO', message: '请选择有效的图片比例' } }
  }
  return { value: { count, aspectRatio: draft.panorama ? '2:1' : draft.aspectRatio } }
}

export function imagePrompt(draft: ImageCreationDraft, system = '') {
  const prompt = draft.panorama
    ? panoramaPrompt(draft.prompt, draft.references.length > 0)
    : applyCameraPrompt(draft.prompt.trim(), draft.camera)
  return prompt ? prefixedPrompt(prompt, system) : ''
}

export function validateImageCreation(
  draft: ImageCreationDraft,
  capabilities: readonly ModelCapability[],
  assets: readonly ImageCreationAsset[],
  system = '',
): ImageCreationValidation {
  const prompt = imagePrompt(draft, system)
  const model = validateModel(draft, capabilities)
  if (model.error !== undefined || model.profile === undefined) {
    return { ok: false, error: model.error ?? { code: 'IMAGE_MODEL_UNAVAILABLE', message: '模型不可用' } }
  }
  const promptError = validatePromptField(prompt, model.profile.parameters.prompt)
  if (promptError !== undefined) return { ok: false, error: promptError }
  const options = validateOptions(draft)
  if (options.error !== undefined || options.value === undefined) {
    return { ok: false, error: options.error ?? { code: 'IMAGE_INVALID_RATIO', message: '比例无效' } }
  }
  const referenceError = validateReferences(draft, assets)
  if (referenceError !== undefined) return { ok: false, error: referenceError }
  return {
    ok: true,
    profile: model.profile,
    request: {
      prompt,
      profileKey: draft.profileKey,
      aspectRatio: options.value.aspectRatio,
      count: options.value.count,
      references: draft.references.map((reference) => ({ ...reference })),
    },
  }
}

export function buildImageGenerationBody(
  snapshot: ImageCreationRequest,
  idempotencyKey: string,
): Record<string, unknown> {
  return {
    purpose: IMAGE_CREATION_PURPOSE,
    profileKey: snapshot.profileKey,
    ...(snapshot.modelId === undefined
      ? {}
      : { expectedModel: { modelId: snapshot.modelId, configVersion: snapshot.configVersion } }),
    idempotencyKey,
    parameters: { prompt: snapshot.prompt, ...(snapshot.quality ? { quality: snapshot.quality } : {}) },
    ...(snapshot.resolution ? { resolution: snapshot.resolution } : {}),
    kind: 'image',
    references: snapshot.references.map((reference) => ({
      role: 'reference',
      assetId: reference.assetId,
      versionId: reference.versionId,
    })),
    aspectRatio: snapshot.aspectRatio,
    count: snapshot.count,
  }
}

/** @deprecated 仅保留旧积分展示协议。人民币费用使用 ModelFee。 */
export function formatFeeMicros(micros: number): string {
  return `${(micros / 1_000_000).toFixed(2)} 积分`
}
