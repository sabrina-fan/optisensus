import { controlIssue, type VideoInput } from './mp-005-video-controls.ts'
import { isVideoAdapter } from './mp-005-video-preflight.ts'
import { videoSceneFailure } from './mp-005-video-preflight.ts'
import {
  MP005_GENERATION_KINDS,
  MP005_GENERATION_LIMITS,
  MP005_GENERATION_ROLES,
  type ModelGenerationKind,
  type ModelGenerationReferenceRole,
  type ModelGenerationSubmission,
  type ModelGenerationWorkflowInput,
} from './mp-005-contract.js'
import type { ModelCapabilityView, ModelParameterFieldView } from './mp-005-views.js'

type GenerationPreflightReference = {
  readonly role: ModelGenerationReferenceRole
  readonly assetId: string
  readonly versionId: string
  readonly mediaType: string
}

type GenerationPreflightPlan = VideoInput & {
  readonly profileKey: string
  readonly configVersion: number
  readonly kind: ModelGenerationKind
  readonly parameters: Record<string, unknown>
  readonly references: readonly GenerationPreflightReference[]
  readonly aspectRatio?: string
  readonly resolution?: string
  readonly count: number
  readonly workflow?: ModelGenerationWorkflowInput
}

type GenerationPreflightFailure = {
  readonly status: number
  readonly code: string
  readonly message: string
}

export type GenerationPreflightResult =
  | { readonly ok: true; readonly plan: GenerationPreflightPlan }
  | { readonly ok: false; readonly failure: GenerationPreflightFailure }

const ROLE_TOKEN_PREFIX = 'generation.role.'
const MAX_REFERENCES_TOKEN_PREFIX = 'generation.max_references.'
const MAX_COUNT_TOKEN_PREFIX = 'generation.max_count.'
const WORKFLOW_TOKEN_PREFIX = 'generation.workflow.'
const SINGLETONS: readonly ModelGenerationReferenceRole[] = ['first_frame', 'last_frame', 'mask']

function failure(status: number, code: string, message: string): GenerationPreflightResult {
  return { ok: false, failure: { status, code, message } }
}

function combinationUnsupported(): GenerationPreflightResult {
  return failure(422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
}

function invalidParameters(): GenerationPreflightResult {
  return failure(400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法')
}

function poolLimit(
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
    const parsed = Number(raw)
    if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) continue
    limit = limit === undefined ? parsed : Math.min(limit, parsed)
  }
  return limit
}

function allowedRolesOf(capabilities: readonly string[]): Set<ModelGenerationReferenceRole> {
  const roles = new Set<ModelGenerationReferenceRole>()
  for (const capability of capabilities) {
    if (!capability.startsWith(ROLE_TOKEN_PREFIX)) continue
    const role = capability.slice(ROLE_TOKEN_PREFIX.length)
    if ((MP005_GENERATION_ROLES as readonly string[]).includes(role)) {
      roles.add(role as ModelGenerationReferenceRole)
    }
  }
  return roles
}

function singletonRole(role: ModelGenerationReferenceRole): boolean {
  return SINGLETONS.includes(role)
}

function mediaAllowed(
  role: ModelGenerationReferenceRole,
  kind: ModelGenerationKind,
  mediaType: string,
): boolean {
  if (role === 'reference') {
    return kind === 'image'
      ? mediaType.startsWith('image/')
      : mediaType.startsWith('image/') || mediaType.startsWith('video/') || mediaType.startsWith('audio/')
  }
  if (role === 'video_reference') return mediaType.startsWith('video/')
  if (role === 'audio_reference') return mediaType.startsWith('audio/')
  return mediaType.startsWith('image/')
}

function kindEnabled(capabilities: readonly string[], kind: ModelGenerationKind): boolean {
  if (!(MP005_GENERATION_KINDS as readonly string[]).includes(kind)) return false
  return capabilities.includes(`generation.${kind}`)
}

function modelUnavailable(profile: ModelCapabilityView): GenerationPreflightResult | undefined {
  if (profile.available) {
    if (profile.authorization.state === 'revoked') {
      return failure(403, 'MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销')
    }
    if (
      !profile.authorization.authorized ||
      (profile.authorization.expiresAt !== null && Date.parse(profile.authorization.expiresAt) <= Date.now())
    ) {
      return failure(403, 'MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期')
    }
    return undefined
  }
  if (profile.unavailableReason === 'MODEL_AUTHORIZATION_REVOKED') {
    return failure(403, 'MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销')
  }
  if (profile.unavailableReason === 'MODEL_AUTHORIZATION_EXPIRED') {
    return failure(403, 'MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期')
  }
  return failure(403, 'MODEL_PROFILE_DISABLED', '模型已停用')
}

function validStringField(field: ModelParameterFieldView, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (field.minLength !== undefined && value.length < field.minLength) return false
  if (field.maxLength !== undefined && value.length > field.maxLength) return false
  return true
}

function validNumericField(field: ModelParameterFieldView, value: unknown): boolean {
  if (typeof value !== 'number') return false
  if (field.type === 'integer') {
    if (!Number.isSafeInteger(value)) return false
  } else if (!Number.isFinite(value)) {
    return false
  }
  if (field.min !== undefined && value < field.min) return false
  if (field.max !== undefined && value > field.max) return false
  return true
}

function validParameterValue(field: ModelParameterFieldView, value: unknown): boolean {
  if (field.type === 'string') return validStringField(field, value)
  if (field.type === 'enum') return typeof value === 'string' && (field.enum ?? []).includes(value)
  if (field.type === 'boolean') return typeof value === 'boolean'
  return validNumericField(field, value)
}

function normalizePreflightParameters(
  fields: Record<string, ModelParameterFieldView>,
  supplied: Record<string, unknown>,
): Record<string, unknown> | undefined {
  for (const key of Object.keys(supplied)) {
    if (!Object.hasOwn(fields, key)) return undefined
  }
  const normalized: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(fields)) {
    if (Object.hasOwn(supplied, name)) {
      const value = supplied[name]
      if (!validParameterValue(field, value)) return undefined
      normalized[name] = value
    } else if (field.default !== undefined) {
      normalized[name] = field.default
    } else if (field.required) {
      return undefined
    }
  }
  return normalized
}

function aspectRatioOptions(profile: ModelCapabilityView): readonly string[] | undefined {
  const field = profile.parameters.aspectRatio
  if (field === undefined || field.type !== 'enum' || field.enum === undefined) return undefined
  return field.enum
}

function workflowFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
): GenerationPreflightResult | undefined {
  if (submission.kind !== 'workflow') {
    return submission.workflow === undefined ? undefined : combinationUnsupported()
  }
  if (submission.workflow === undefined) return combinationUnsupported()
  if (!profile.capabilities.includes('generation.workflow')) return combinationUnsupported()
  const { key, version } = submission.workflow
  const published = profile.generation
  if (
    !published?.kinds.includes('workflow') ||
    !published.workflows.some((entry) => entry.key === key && entry.versions.includes(version))
  ) {
    return failure(422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '工作流版本未发布或已下线')
  }
  return workflowLimits(published, submission) ?? workflowToken(profile, key, version)
}

function workflowLimits(
  published: NonNullable<ModelCapabilityView['generation']>,
  submission: ModelGenerationSubmission,
) {
  const { aspectRatio, resolution, count } = submission
  if (
    (count ?? 1) > published.maxCount ||
    (aspectRatio && !published.aspectRatios.includes(aspectRatio)) ||
    (resolution ? !published.resolutions.includes(resolution) : published.resolutions.length > 0)
  )
    return combinationUnsupported()
  return undefined
}

function workflowToken(profile: ModelCapabilityView, key: string, version: string) {
  const enumerated = profile.capabilities.filter(
    (capability) =>
      capability.startsWith(WORKFLOW_TOKEN_PREFIX) && capability.length > WORKFLOW_TOKEN_PREFIX.length,
  )
  if (enumerated.length === 0) return undefined
  const token = `${WORKFLOW_TOKEN_PREFIX}${key}.${version}`
  return profile.capabilities.includes(token) ? undefined : combinationUnsupported()
}

function shapeRoleCompatible(kind: ModelGenerationKind, role: ModelGenerationReferenceRole): boolean {
  return kind !== 'image' || role === 'reference' || role === 'mask'
}

function validReference(
  roles: ReadonlySet<ModelGenerationReferenceRole>,
  kind: ModelGenerationKind,
  role: ModelGenerationReferenceRole,
  mediaType: string,
  singletons: Set<ModelGenerationReferenceRole>,
): boolean {
  if (!roles.has(role)) return false
  if (!shapeRoleCompatible(kind, role)) return false
  if (!mediaAllowed(role, kind, mediaType)) return false
  if (!singletonRole(role)) return true
  if (singletons.has(role)) return false
  singletons.add(role)
  return true
}

function maxReferencesOf(capabilities: readonly string[]): number {
  return (
    poolLimit(capabilities, MAX_REFERENCES_TOKEN_PREFIX, 0, MP005_GENERATION_LIMITS.maxReferences) ??
    MP005_GENERATION_LIMITS.maxReferences
  )
}

function referencesFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
  generation?: ModelCapabilityView['generation'],
): GenerationPreflightResult | undefined {
  const references = submission.references
  const limit = generation?.maxReferences ?? maxReferencesOf(profile.capabilities)
  if (references.length > limit) return combinationUnsupported()
  const roles = generation ? new Set(generation.referenceRoles) : allowedRolesOf(profile.capabilities)
  const singletons = new Set<ModelGenerationReferenceRole>()
  for (const [index, reference] of references.entries()) {
    const mediaType = mediaTypes[index]
    if (mediaType === undefined) return combinationUnsupported()
    if (!validReference(roles, submission.kind, reference.role, mediaType, singletons)) {
      return combinationUnsupported()
    }
  }
  return undefined
}

function supportedImageReferences(submission: ModelGenerationSubmission, types: readonly string[]) {
  return (
    submission.references.every(
      (ref) => ref.role === 'reference' && ref.assetUri === undefined && ref.realPerson === undefined,
    ) && types.every((type) => ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(type))
  )
}

// 百炼的图片档案只在 parameters 中声明提示词，比例、张数和参考能力由 generation 发布。
function bailianImageFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
) {
  const config = profile.generation
  const { aspectRatio, resolution, workflow } = submission
  if (
    !config?.kinds.includes('image') ||
    (submission.count ?? 1) > config.maxCount ||
    (aspectRatio !== undefined && !config.aspectRatios.includes(aspectRatio)) ||
    resolution !== undefined ||
    workflow !== undefined ||
    !supportedImageReferences(submission, mediaTypes)
  )
    return combinationUnsupported()
  return referencesFailure(profile, submission, mediaTypes, config)
}

function countFailure(
  profile: ModelCapabilityView,
  requested: number | undefined,
): GenerationPreflightResult | undefined {
  const maxCount =
    poolLimit(profile.capabilities, MAX_COUNT_TOKEN_PREFIX, 1, MP005_GENERATION_LIMITS.maxCount) ?? 1
  return (requested ?? 1) > maxCount ? combinationUnsupported() : undefined
}

function ratioFailure(
  profile: ModelCapabilityView,
  aspectRatio: string | undefined,
): GenerationPreflightResult | undefined {
  if (aspectRatio === undefined) return undefined
  const ratios = aspectRatioOptions(profile)
  return ratios === undefined || !ratios.includes(aspectRatio) ? combinationUnsupported() : undefined
}

function optionsFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
): GenerationPreflightResult | undefined {
  const count = countFailure(profile, submission.count)
  if (count !== undefined) return count
  if (submission.kind === 'workflow') return workflowFailure(profile, submission)
  const ratio = ratioFailure(profile, submission.aspectRatio)
  if (ratio !== undefined) return ratio
  return workflowFailure(profile, submission)
}

function buildPlan(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
  parameters: Record<string, unknown>,
): GenerationPreflightResult {
  const fallbackRatio = typeof parameters.aspectRatio === 'string' ? parameters.aspectRatio : undefined
  const aspectRatio = submission.aspectRatio ?? fallbackRatio
  return {
    ok: true,
    plan: {
      profileKey: profile.profileKey,
      configVersion: profile.configVersion,
      kind: submission.kind,
      ...(submission.elements && { elements: submission.elements }),
      ...(submission.shots && { shots: submission.shots }),
      ...(submission.sourceDraft && { sourceDraft: submission.sourceDraft }),
      parameters,
      references: submission.references.map((reference, index) => ({
        role: reference.role,
        assetId: reference.assetId,
        versionId: reference.versionId,
        mediaType: mediaTypes[index] as string,
      })),
      ...(aspectRatio === undefined ? {} : { aspectRatio }),
      ...(submission.resolution === undefined ? {} : { resolution: submission.resolution }),
      count: submission.count ?? 1,
      ...(submission.workflow === undefined ? {} : { workflow: submission.workflow }),
    },
  }
}

function profileFailure(profile: ModelCapabilityView, submission: ModelGenerationSubmission, video: boolean) {
  if (profile.provider === 'jimeng' && submission.kind !== 'video') return combinationUnsupported()
  const unavailable = modelUnavailable(profile)
  if (unavailable !== undefined) return unavailable
  const expected = submission.expectedModel
  if (expected && (expected.modelId !== profile.modelId || expected.configVersion !== profile.configVersion))
    return failure(409, 'MODEL_CONFIG_CHANGED', '模型配置已更新，请重新核价')
  if (!video && !kindEnabled(profile.capabilities, submission.kind)) return combinationUnsupported()
  return undefined
}

function usesVideoAdapter(profile: ModelCapabilityView, submission: ModelGenerationSubmission) {
  return submission.kind === 'video' && isVideoAdapter(profile.provider)
}

function videoFailure(
  reason: NonNullable<ReturnType<typeof videoSceneFailure>>,
  profile: ModelCapabilityView,
  context: 'preflight' | 'video-order',
) {
  if (context !== 'video-order' || profile.provider !== 'seedance') return combinationUnsupported()
  if (reason === 'authorization')
    return failure(422, 'MODEL_GENERATION_AUTHORIZATION_REQUIRED', '模型生成缺少真人授权')
  if (reason === 'provider') return failure(422, 'MODEL_GENERATION_UNSUPPORTED', '模型供应商不支持该生成任务')
  return combinationUnsupported()
}

function sceneFailure(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
  parameters: Record<string, unknown>,
  context: 'preflight' | 'video-order',
) {
  if (usesVideoAdapter(profile, submission)) {
    const reason = videoSceneFailure(profile, submission, mediaTypes, parameters)
    if (reason) return videoFailure(reason, profile, context)
    return referencesFailure(profile, submission, mediaTypes, profile.generation)
  }
  if (profile.provider === 'bailian' && submission.kind === 'image') {
    if (typeof parameters.prompt !== 'string' || !parameters.prompt.trim()) return invalidParameters()
    return bailianImageFailure(profile, submission, mediaTypes)
  }
  const generation = submission.kind === 'workflow' ? profile.generation : undefined
  return optionsFailure(profile, submission) ?? referencesFailure(profile, submission, mediaTypes, generation)
}

export function preflightGeneration(
  profile: ModelCapabilityView,
  submission: ModelGenerationSubmission,
  mediaTypes: readonly string[],
  context: 'preflight' | 'video-order' = 'preflight',
): GenerationPreflightResult {
  const video = usesVideoAdapter(profile, submission)
  const unavailable = profileFailure(profile, submission, video)
  if (unavailable !== undefined) return unavailable
  if (submission.sourceDraft) return promotionPlan(profile, submission)
  const issue = controlIssue(profile.generation, submission, mediaTypes)
  if (issue) return failure(422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', issue)
  const parameters = normalizePreflightParameters(profile.parameters, submission.parameters)
  if (parameters === undefined) return invalidParameters()
  const extra = submission.elements?.reduce((sum, e) => sum + e.references.length, 0) ?? 0
  if (mediaTypes.length !== submission.references.length + extra) return combinationUnsupported()
  const unsupported = sceneFailure(
    profile,
    submission,
    mediaTypes.slice(0, submission.references.length),
    parameters,
    context,
  )
  return unsupported ?? buildPlan(profile, submission, mediaTypes, parameters)
}

function promotionPlan(profile: ModelCapabilityView, submission: ModelGenerationSubmission) {
  const config = profile.generation
  if (
    !config?.videoControls?.draftPromotion ||
    !config.resolutions.includes('1080p') ||
    !submission.expectedModel ||
    profile.purpose !== submission.purpose ||
    profile.profileKey !== submission.profileKey
  )
    return failure(422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '当前档案未授权草稿转正片')
  return buildPlan(profile, submission, [], {})
}
