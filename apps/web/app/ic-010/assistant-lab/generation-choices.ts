import { IMAGE_CREATION_MAX_COUNT } from '../../../lib/image-creation-model.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { parseCapabilitiesEnvelope, type ModelCapability } from '../../../lib/model-settings-model.ts'
import { generationProfiles } from './assistant-api.ts'

function authorized(model: ModelCapability) {
  const auth = model.authorization
  return (
    !model.unavailableReason &&
    model.available &&
    auth.authorized &&
    auth.state === 'active' &&
    (auth.expiresAt === null || Date.parse(auth.expiresAt) > Date.now())
  )
}

function voiceCaption(model: ModelCapability, requested: unknown) {
  const field = model.parameters.voice
  if (!field || field.type !== 'enum' || /clone|design/iu.test(model.modelId)) return undefined
  const voice = requested === undefined ? field.default : requested
  if (typeof voice !== 'string' || !voice.trim() || !field.enum?.includes(voice)) return undefined
  return requested === undefined ? ' · 默认音色 ' + voice : ''
}

function acceptsReference(config: Record<string, unknown>) {
  return (
    Array.isArray(config.referenceRoles) &&
    config.referenceRoles.includes('reference') &&
    typeof config.maxReferences === 'number' &&
    Number.isSafeInteger(config.maxReferences) &&
    config.maxReferences > 0
  )
}

function visualLimit(raw: unknown, kind: string, edit: boolean) {
  const config = asRecord(asRecord(raw)?.generation)
  if (!config || (edit && !acceptsReference(config))) return 0
  const kinds = config.kinds
  if (!Array.isArray(kinds) || !kinds.includes(kind)) return 0
  const limit = config.maxCount
  return typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 1 ? limit : 0
}

function splitImages(kind: string, count: unknown, limit: number) {
  if (kind === 'image' && typeof count === 'number' && count > Math.min(limit, IMAGE_CREATION_MAX_COUNT))
    return count
  return undefined
}

async function loadProfiles(workspaceId: string, purpose: string) {
  const response = await generationProfiles(workspaceId, purpose)
  if (!response.ok) throw Error()
  const profiles = parseCapabilitiesEnvelope(response.value)
  const raw = response.value.profiles
  if (!profiles || !Array.isArray(raw)) throw Error()
  const rows: unknown[] = raw
  return profiles.flatMap((model, i) => (model.purpose === purpose ? [{ model, raw: rows[i] }] : []))
}

function supports(model: ModelCapability, kind: string) {
  if (kind === 'audio')
    return model.capabilities.includes('speech.synthesize') || model.capabilities.includes('audio.synthesize')
  return (
    model.capabilities.includes('generation.' + kind) ||
    (kind === 'video' && model.capabilities.includes('video.generate'))
  )
}

export async function generationChoices(
  workspaceId: string,
  purpose: string,
  kind: string,
  args: { voice: unknown; count: unknown; edit: boolean },
) {
  const purposes = kind === 'video' ? [purpose, 'media.generate'] : [purpose]
  const profiles = (await Promise.all(purposes.map((p) => loadProfiles(workspaceId, p)))).flat()
  return profiles.flatMap(({ model, raw }, i) => {
    if (!authorized(model) || !supports(model, kind)) return []
    if (profiles.some((p, j) => j !== i && p.model.profileKey === model.profileKey)) return []
    const caption = kind === 'audio' ? voiceCaption(model, args.voice) : ''
    if (caption === undefined) return []
    const limit = visualLimit(raw, kind, args.edit)
    if (kind !== 'audio' && !limit) return []
    const splitCount = splitImages(kind, args.count, limit)
    const { profileKey, modelId, configVersion } = model
    return [
      {
        id: profileKey,
        ...(splitCount && { splitCount }),
        name: profileKey + ' · ' + modelId + ' · v' + configVersion + caption,
        expectedModel: { modelId, configVersion },
      },
    ]
  })
}
