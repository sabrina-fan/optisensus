import type { ModelCapabilityView, ModelParameterFieldView } from '../mp-005-views.js'
import { authorized } from './media-fields.js'
import { currentTraceId } from '../observability-context.js'
import { platformTraceId } from '../mp-005-contract.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { AssistantScope } from './types.js'

function publicName(value: string) {
  return !/^(?:sk-|bearer|https?:|data:|localhost[:.]|127[.])|[/]{2}|:.*@/iu.test(value)
}
function usable(profile: ModelCapabilityView, purpose: string) {
  return (
    profile.purpose === purpose &&
    publicName(profile.modelId) &&
    publicName(profile.profileKey) &&
    profile.available &&
    !profile.unavailableReason &&
    authorized(profile.authorization)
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
  return profiles.flatMap((p) => {
    const g = p.generation
    if (!g?.kinds.includes(kind) || !p.capabilities.includes('generation.' + kind)) return []
    const { aspectRatios, resolutions, maxCount, referenceRoles, maxReferences } = g
    const fields = ['quality', 'size', 'resolution', 'aspectRatio']
    if (kind === 'video') fields.push('durationSec', 'seconds', 'generateAudio', 'watermark', 'fps')
    return [{ ...profileView(p, fields), aspectRatios, resolutions, maxCount, referenceRoles, maxReferences }]
  })
}
export async function generationConfig(
  gateway: Pick<PlatformGatewayService, 'listCapabilities'>,
  scope: AssistantScope,
) {
  const traceId = platformTraceId(currentTraceId())
  async function list(purpose: string) {
    const profiles = await gateway.listCapabilities(scope, scope.userId, { purpose }, traceId)
    return profiles.filter((p) => usable(p, purpose)).sort((a, b) => a.profileKey.localeCompare(b.profileKey))
  }
  const [text, media, audio] = await Promise.all([
    list('text.generate'),
    list('media.generate'),
    list('speech.synthesize'),
  ])
  return {
    ok: true,
    imageCount: 1,
    autoGenerateMedia: false,
    text: text.filter((p) => p.capabilities.includes('text.generate')).map((p) => profileView(p, [])),
    image: mediaViews(media, 'image'),
    video: mediaViews(media, 'video'),
    audio: audio
      .filter((p) => p.capabilities.includes('speech.synthesize'))
      .map((p) => profileView(p, ['voice', 'language', 'format', 'speed', 'rate'])),
  }
}
