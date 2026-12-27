import { IMAGE_CREATION_MAX_COUNT } from '../../../lib/image-creation-model.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { parseCapabilitiesEnvelope, type ModelCapability } from '../../../lib/model-settings-model.ts'
import { generationProfiles } from './assistant-api.ts'

function authorized(model: ModelCapability, purpose: string) {
  const auth = model.authorization
  return (
    model.purpose === purpose &&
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

function visualLimit(raw: unknown, kind: string) {
  const config = asRecord(asRecord(raw)?.generation)
  const kinds = config?.kinds
  if (!Array.isArray(kinds) || !kinds.includes(kind)) return 0
  const limit = config?.maxCount
  return typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 1 ? limit : 0
}

function splitImages(kind: string, count: unknown, limit: number) {
  if (kind === 'image' && typeof count === 'number' && count > Math.min(limit, IMAGE_CREATION_MAX_COUNT))
    return count
  return undefined
}

export async function generationChoices(
  workspaceId: string,
  purpose: string,
  kind: string,
  args: { voice: unknown; count: unknown },
) {
  const response = await generationProfiles(workspaceId, purpose)
  if (!response.ok) throw Error()
  const profiles = parseCapabilitiesEnvelope(response.value)
  const raw = response.value.profiles
  if (!profiles || !Array.isArray(raw)) throw Error()
  return profiles.flatMap((model, i) => {
    if (!authorized(model, purpose)) return []
    if (profiles.some((p, j) => j !== i && p.profileKey === model.profileKey)) return []
    const caption = kind === 'audio' ? voiceCaption(model, args.voice) : ''
    if (caption === undefined) return []
    const limit = visualLimit(raw[i], kind)
    if (kind !== 'audio' && (!model.capabilities.includes('generation.' + kind) || !limit)) return []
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
