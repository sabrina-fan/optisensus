import type { ModelCapabilityView, ModelParameterFieldView } from '../mp-005-views.js'
import type { GenerationKind } from './generation-fields.js'
import { authorized } from './media-fields.js'
import { currentTraceId } from '../observability-context.js'
import { platformTraceId } from '../mp-005-contract.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { AssistantScope } from './types.js'

function publicName(value: string) {
  return !/^(?:sk-|bearer|https?:|data:|localhost[:.]|127[.])|[/]{2}|:.*@/iu.test(value)
}
function usable(profile: ModelCapabilityView) {
  return (
    publicName(profile.modelId) &&
    publicName(profile.profileKey) &&
    profile.available &&
    !profile.unavailableReason &&
    authorized(profile.authorization)
  )
}
type Gateway = Pick<PlatformGatewayService, 'listCapabilities'>

const purposes: Record<GenerationKind, string[]> = {
  image: ['media.generate'],
  video: ['media.generate', 'video.generate'],
  audio: ['speech.synthesize'],
}

export function supportsGeneration(profile: ModelCapabilityView, kind: GenerationKind) {
  const { purpose, capabilities, generation } = profile
  if (!purposes[kind].includes(purpose)) return false
  if (kind === 'audio')
    return capabilities.includes('speech.synthesize') || capabilities.includes('audio.synthesize')
  if (!generation?.kinds.includes(kind)) return false
  if (kind === 'image') return capabilities.includes('generation.image')
  return capabilities.includes('generation.video') || capabilities.includes('video.generate')
}

async function listProfiles(gateway: Gateway, scope: AssistantScope, requested: string[]) {
  const traceId = platformTraceId(currentTraceId())
  const groups = await Promise.all(
    requested.map(async (purpose) => {
      const profiles = await gateway.listCapabilities(scope, scope.userId, { purpose }, traceId)
      return profiles.filter((p) => p.purpose === purpose)
    }),
  )
  return groups.flat().sort((a, b) => a.profileKey.localeCompare(b.profileKey))
}

export async function selectedProfile(
  gateway: Gateway,
  scope: AssistantScope,
  kind: GenerationKind,
  key: string,
) {
  const profiles = await listProfiles(gateway, scope, purposes[kind])
  return generationProfiles(profiles, kind).find((p) => p.profileKey === key)
}

function generationProfiles(profiles: ModelCapabilityView[], kind: GenerationKind) {
  // 确认请求没有用途字段，同一档案键不能在多个候选中猜选。
  const unique = new Map<string, ModelCapabilityView | null>()
  for (const profile of profiles) {
    if (!purposes[kind].includes(profile.purpose)) continue
    const key = profile.profileKey
    unique.set(key, unique.has(key) ? null : profile)
  }
  return [...unique.values()].filter(
    (p): p is ModelCapabilityView => !!p && usable(p) && supportsGeneration(p, kind),
  )
}

function option(value: unknown) {
  return typeof value === 'string' && /^[\p{L}\d][\p{L}\d._:-]{0,63}$/u.test(value) && publicName(value)
}
function fieldView(field: ModelParameterFieldView) {
  const { min, max, default: value } = field
  const choices = field.enum?.filter(option)
  return {
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(typeof value === 'number' || typeof value === 'boolean' || option(value) ? { default: value } : {}),
    ...(choices?.length ? { enum: choices } : {}),
  }
}
function profileView(profile: ModelCapabilityView, keys: string[]) {
  const { profileKey, modelId, configVersion, parameters } = profile
  const settings: Record<string, unknown> = {}
  for (const key of keys) {
    const field = parameters[key]
    if (!field) continue
    const view = fieldView(field)
    if (Object.keys(view).length) settings[key] = view
  }
  return { profileKey, modelId, configVersion, settings }
}
function mediaViews(profiles: ModelCapabilityView[], kind: 'image' | 'video') {
  return generationProfiles(profiles, kind).flatMap((p) => {
    const g = p.generation
    if (!g) return []
    const { aspectRatios, resolutions, maxCount, referenceRoles, maxReferences } = g
    const fields = ['quality', 'size', 'resolution', 'aspectRatio']
    if (kind === 'video') fields.push('durationSec', 'seconds', 'generateAudio', 'watermark', 'fps')
    return [{ ...profileView(p, fields), aspectRatios, resolutions, maxCount, referenceRoles, maxReferences }]
  })
}
export async function generationConfig(gateway: Gateway, scope: AssistantScope) {
  const requested = new Set(['text.generate', ...Object.values(purposes).flat()])
  const profiles = await listProfiles(gateway, scope, [...requested])
  const text = profiles.filter((p) => p.purpose === 'text.generate' && usable(p))
  return {
    ok: true,
    imageCount: 1,
    autoGenerateMedia: false,
    text: text.filter((p) => p.capabilities.includes('text.generate')).map((p) => profileView(p, [])),
    image: mediaViews(profiles, 'image'),
    video: mediaViews(profiles, 'video'),
    audio: generationProfiles(profiles, 'audio').map((p) =>
      profileView(p, ['voice', 'language', 'format', 'speed', 'rate']),
    ),
  }
}
