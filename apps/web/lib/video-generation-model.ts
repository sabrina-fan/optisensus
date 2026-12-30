import {
  publishedPolicy,
  outputResolution,
  validateScene,
  videoRatioChoices,
} from './video-generation-policy.ts'
import { prefixedPrompt } from './ic-generation-prompt.ts'
import { applyCameraPrompt } from './camera/camera-control.ts'
import {
  buildMemberParameters,
  initialMemberValues,
  unavailableReasonLabel,
  type ModelCapability,
  type ModelParameterField,
} from './model-settings-model.ts'
import {
  isVideoPurpose,
  VIDEO_REFERENCE_ROLES,
  VIDEO_REFERENCE_ROLE_LABELS,
  type VideoAsset,
  type VideoFormDraft,
  type VideoGenerationReference,
  type VideoGenerationRequestBody,
  type VideoModelPolicy,
  type VideoReferenceDraft,
  type VideoReferenceRole,
} from './video-generation-types.ts'

const ROLE_TOKEN_PREFIX = 'generation.role.'
const MAX_REFERENCES_TOKEN_PREFIX = 'generation.max_references.'
const MAX_COUNT_TOKEN_PREFIX = 'generation.max_count.'
const SINGLETON_ROLES: readonly VideoReferenceRole[] = ['first_frame', 'last_frame', 'mask']

function boundedTokenLimit(
  capabilities: readonly string[],
  prefix: string,
  min: number,
  max: number,
): number | undefined {
  let limit: number | undefined
  for (const capability of capabilities) {
    if (!capability.startsWith(prefix)) continue
    const raw = capability.slice(prefix.length)
    if (!/^(?:0|[1-9][0-9]*)$/u.test(raw)) continue
    const value = Number(raw)
    if (!Number.isSafeInteger(value) || value < min || value > max) continue
    limit = limit === undefined ? value : Math.min(limit, value)
  }
  return limit
}

function isVideoReferenceRole(value: string): value is VideoReferenceRole {
  return (VIDEO_REFERENCE_ROLES as readonly string[]).includes(value)
}

function isSingletonReferenceRole(role: string): boolean {
  return (SINGLETON_ROLES as readonly string[]).includes(role)
}

export function deriveVideoPolicy(profile: ModelCapability): VideoModelPolicy | undefined {
  if (!isVideoPurpose(profile.purpose)) return
  if (
    profile.provider === 'jimeng' &&
    (!('generation' in profile) ||
      !profile.available ||
      !profile.authorization.authorized ||
      profile.modelId.startsWith('seedance2.5'))
  )
    return
  const legacy = legacyPolicy(profile)
  if ('generation' in profile) return publishedPolicy(legacy, profile.generation)
  return profile.capabilities.includes('generation.video') ? legacy : undefined
}
function legacyPolicy(profile: ModelCapability): VideoModelPolicy {
  const roleTokens = new Set(
    profile.capabilities
      .filter((capability) => capability.startsWith(ROLE_TOKEN_PREFIX))
      .map((capability) => capability.slice(ROLE_TOKEN_PREFIX.length)),
  )
  const roles = VIDEO_REFERENCE_ROLES.filter((role) => roleTokens.has(role))
  const maxReferences = boundedTokenLimit(profile.capabilities, MAX_REFERENCES_TOKEN_PREFIX, 0, 8) ?? 8
  const maxCount = boundedTokenLimit(profile.capabilities, MAX_COUNT_TOKEN_PREFIX, 1, 10) ?? 1
  const ratioField = profile.parameters.aspectRatio
  const aspectRatios =
    ratioField?.type === 'enum' && ratioField.enum !== undefined ? [...new Set(ratioField.enum)] : []
  return {
    profile,
    roles,
    maxReferences,
    maxCount,
    aspectRatios,
    supportsAudio: profile.parameters.generateAudio?.type === 'boolean',
    supportsNegativePrompt: profile.parameters.negativePrompt !== undefined,
  }
}

export function videoPoliciesOf(models: readonly ModelCapability[]): VideoModelPolicy[] {
  const policies: VideoModelPolicy[] = []
  for (const model of models) {
    const policy = deriveVideoPolicy(model)
    if (policy !== undefined) policies.push(policy)
  }
  return policies
}

export function initialVideoDraft(policy: VideoModelPolicy): VideoFormDraft {
  const parameterValues = initialMemberValues(policy.profile.parameters)
  if (policy.resolutions?.length)
    parameterValues.resolution = policy.resolutions.includes(String(parameterValues.resolution))
      ? String(parameterValues.resolution)
      : ''
  const initialRatio = String(parameterValues.aspectRatio ?? '')
  const aspectRatio = policy.aspectRatios.includes(initialRatio)
    ? initialRatio
    : (policy.aspectRatios[0] ?? '')
  if (policy.profile.parameters.aspectRatio !== undefined) {
    parameterValues.aspectRatio = aspectRatio
  }
  return {
    purpose: policy.profile.purpose,
    profileKey: policy.profile.profileKey,
    parameterValues,
    aspectRatio,
    count: 1,
    references: [],
  }
}

export function nextVideoReferenceDraft(
  policy: VideoModelPolicy,
  existing: readonly VideoReferenceDraft[],
  id: string,
): VideoReferenceDraft {
  const usedSingletons = new Set(existing.map((reference) => reference.role))
  const role =
    policy.roles.find(
      (candidate) => !isSingletonReferenceRole(candidate) || !usedSingletons.has(candidate),
    ) ??
    policy.roles[0] ??
    ''
  return { id, role, assetId: '' }
}

function selectedVideoAsset(assets: readonly VideoAsset[], assetId: string): VideoAsset | undefined {
  return assets.find((asset) => asset.id === assetId)
}

function normalizedVideoContentType(contentType: string): string {
  return contentType.split(';', 1)[0]!.trim().toLowerCase()
}

function videoMediaCompatible(role: VideoReferenceRole, contentType: string): boolean {
  const mediaType = normalizedVideoContentType(contentType)
  if (role === 'reference') {
    return mediaType.startsWith('image/') || mediaType.startsWith('video/') || mediaType.startsWith('audio/')
  }
  if (role === 'video_reference') return mediaType.startsWith('video/')
  if (role === 'audio_reference') return mediaType.startsWith('audio/')
  return mediaType.startsWith('image/')
}

export function videoRoleOptionLabel(role: VideoReferenceRole): string {
  return `${VIDEO_REFERENCE_ROLE_LABELS[role]}（${role}）`
}

export function videoAssetOptionLabel(asset: VideoAsset): string {
  const normalized = normalizedVideoContentType(asset.contentType)
  return `${asset.name}（v${asset.versionNumber} · ${normalized || '未知类型'}）`
}

export function videoModelStatusText(profile: ModelCapability): string {
  return profile.available ? '可用' : unavailableReasonLabel(profile.unavailableReason)
}

function referenceMediaError(role: VideoReferenceRole, contentType: string): string {
  const label = VIDEO_REFERENCE_ROLE_LABELS[role]
  if (role === 'video_reference') return `参考视频需要视频素材（当前为 ${contentType || '未知类型'}）`
  if (role === 'audio_reference') return `参考音频需要音频素材（当前为 ${contentType || '未知类型'}）`
  if (role === 'reference') return `参考素材类型不受支持（当前为 ${contentType || '未知类型'}）`
  return `${label}需要图片素材（当前为 ${contentType || '未知类型'}）`
}

export type VideoDraftValidation =
  | { ok: true; body: VideoGenerationRequestBody }
  | { ok: false; errors: string[] }

function modelSupportsRole(policy: VideoModelPolicy, role: VideoReferenceRole): boolean {
  return policy.roles.includes(role)
}

type ReferenceValidationContext = { singletons: Set<string>; errors: string[] }

function validateReferenceItem(
  policy: VideoModelPolicy,
  reference: VideoReferenceDraft,
  index: number,
  assets: readonly VideoAsset[],
  context: ReferenceValidationContext,
): VideoGenerationReference | undefined {
  const { singletons, errors } = context
  const role = reference.role
  if (!isVideoReferenceRole(role) || !modelSupportsRole(policy, role)) {
    errors.push(`参考输入 ${index + 1} 的角色不受当前模型支持`)
    return undefined
  }
  const asset = selectedVideoAsset(assets, reference.assetId)
  if (asset === undefined || asset.status !== 'active') {
    errors.push(`参考输入 ${index + 1} 未选择可用的项目素材`)
    return undefined
  }
  if (!videoMediaCompatible(role, asset.contentType)) {
    errors.push(
      `参考输入 ${index + 1}：${referenceMediaError(role, normalizedVideoContentType(asset.contentType))}`,
    )
  }
  if (isSingletonReferenceRole(role)) {
    if (singletons.has(role)) {
      errors.push(`${VIDEO_REFERENCE_ROLE_LABELS[role]}只能选择一个参考素材`)
      return undefined
    }
    singletons.add(role)
  }
  return { role, assetId: asset.id, versionId: asset.versionId }
}

function validateReferences(
  policy: VideoModelPolicy,
  draft: VideoFormDraft,
  assets: readonly VideoAsset[],
  errors: string[],
): VideoGenerationReference[] {
  if (draft.references.length > policy.maxReferences) {
    errors.push(`当前模型最多支持 ${policy.maxReferences} 个参考输入`)
  }
  if (draft.references.length > 0 && policy.roles.length === 0) {
    errors.push('当前模型不支持参考输入')
  }
  const context: ReferenceValidationContext = { singletons: new Set<string>(), errors }
  const references: VideoGenerationReference[] = []
  for (const [index, reference] of draft.references.entries()) {
    const parsed = validateReferenceItem(policy, reference, index, assets, context)
    if (parsed !== undefined) references.push(parsed)
  }
  return references
}

function validateAspectRatio(policy: VideoModelPolicy, ratio: string, errors: string[]): void {
  if (policy.aspectRatios.length === 0) {
    if (ratio.length > 0) errors.push('当前模型未声明画面比例选项')
    return
  }
  if (!videoRatioChoices(policy).includes(ratio)) {
    errors.push(`画面比例需为模型支持的选项：${policy.aspectRatios.join(' / ')}`)
  }
}

function validateCount(policy: VideoModelPolicy, count: number, errors: string[]): void {
  const valid = Number.isSafeInteger(count) && count >= 1 && count <= policy.maxCount
  if (!valid) errors.push(`生成数量需在 1 到 ${policy.maxCount} 之间`)
}

export function videoPrompt(draft: VideoFormDraft, system: string) {
  const subject = typeof draft.parameterValues.prompt === 'string' ? draft.parameterValues.prompt.trim() : ''
  const prompt = applyCameraPrompt(subject, draft.camera)
  return prompt ? prefixedPrompt(prompt, system) : ''
}

function validateAccess(policy: VideoModelPolicy, draft: VideoFormDraft, errors: string[]) {
  if (!policy.profile.available) {
    errors.push(`模型不可用：${unavailableReasonLabel(policy.profile.unavailableReason)}`)
  }
  const auth = policy.profile.authorization
  if (
    auth.state !== 'active' ||
    !auth.authorized ||
    (auth.expiresAt !== null && !(Date.parse(auth.expiresAt) > Date.now()))
  )
    errors.push('模型授权无效，请刷新')
  if (
    policy.profile.profileKey !== draft.profileKey ||
    (draft.purpose !== undefined && draft.purpose !== policy.profile.purpose)
  )
    errors.push('模型已变化，请重新选择')
}

function validateDraftParameters(
  policy: VideoModelPolicy,
  draft: VideoFormDraft,
  errors: string[],
  system: string,
): Record<string, unknown> | undefined {
  validateAccess(policy, draft, errors)
  const values = { ...draft.parameterValues }
  if ((system || draft.camera?.enabled) && policy.profile.parameters.prompt?.type === 'string') {
    values.prompt = videoPrompt(draft, system)
  }
  if (policy.profile.parameters.aspectRatio !== undefined) {
    values.aspectRatio = draft.aspectRatio
  }
  const built = buildMemberParameters(policy.profile.parameters, values)
  if (!built.ok) errors.push(built.message)
  validateAspectRatio(policy, draft.aspectRatio, errors)
  validateCount(policy, draft.count, errors)
  return built.ok ? built.value : undefined
}

export function validateVideoDraft(
  policy: VideoModelPolicy,
  draft: VideoFormDraft,
  assets: readonly VideoAsset[],
  idempotencyKey: string,
  system = '',
): VideoDraftValidation {
  const errors: string[] = []
  const parameters = validateDraftParameters(policy, draft, errors, system)
  const references = validateReferences(policy, draft, assets, errors)
  const resolution = outputResolution(policy, draft, errors)
  if (policy.resolutions?.length && parameters) {
    validateScene({ policy, draft }, parameters, references, assets, errors)
  }
  if (errors.length > 0) return { ok: false, errors }
  if (parameters === undefined) return { ok: false, errors: ['生成参数不合法'] }
  const { purpose } = policy.profile
  if (!isVideoPurpose(purpose)) return { ok: false, errors: ['模型用途已变化，请重新选择'] }
  return {
    ok: true,
    body: {
      purpose,
      profileKey: policy.profile.profileKey,
      idempotencyKey,
      parameters,
      kind: 'video',
      count: draft.count,
      ...videoOptions(draft, resolution, references),
    },
  }
}

function videoOptions(
  draft: VideoFormDraft,
  resolution: string | undefined,
  references: VideoGenerationReference[],
) {
  return {
    ...(resolution ? { resolution } : {}),
    ...(draft.aspectRatio.length > 0 ? { aspectRatio: draft.aspectRatio } : {}),
    ...(references.length > 0 ? { references } : {}),
  }
}

export function formatByteSize(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

export function formatDurationMs(value: number | undefined): string {
  if (value === undefined) return '未提供'
  if (value < 1000) return `${value} ms`
  return `${(value / 1000).toFixed(1)} s`
}

export function parameterFieldLabel(name: string): string {
  if (name === 'prompt') return '提示词'
  if (name === 'negativePrompt') return '负面提示词'
  if (name === 'omniReferenceTaskType') return '参考任务类型'
  if (name === 'draft') return '草稿模式'
  if (name === 'watermark') return '水印'
  if (name === 'duration' || name === 'durationSec') return '时长（秒）'
  if (name === 'generateAudio') return '生成声音'
  if (name === 'aspectRatio') return '画面比例'
  return name
}

function intervalHint(prefix: string, low: number | undefined, high: number | undefined): string | undefined {
  if (low === undefined && high === undefined) return undefined
  return `${prefix} ${low ?? '−∞'}–${high ?? '∞'}`
}

export function parameterFieldHint(field: ModelParameterField): string {
  const parts = [field.required ? '必填' : '可选']
  const hints = [
    intervalHint('范围', field.min, field.max),
    intervalHint('长度', field.minLength, field.maxLength),
    field.enum === undefined ? undefined : `选项 ${field.enum.join(' / ')}`,
    field.default === undefined ? undefined : `默认 ${JSON.stringify(field.default)}`,
  ]
  for (const hint of hints) if (hint !== undefined) parts.push(hint)
  return parts.join(' · ')
}
