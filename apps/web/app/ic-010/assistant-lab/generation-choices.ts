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

function supportsKind(raw: unknown, kind: string, count: unknown) {
  const config = asRecord(asRecord(raw)?.generation)
  const kinds = config?.kinds
  if (!Array.isArray(kinds) || !kinds.includes(kind)) return false
  return (
    count === undefined ||
    (typeof count === 'number' && typeof config?.maxCount === 'number' && count <= config.maxCount)
  )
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
    if (
      kind !== 'audio' &&
      (!model.capabilities.includes('generation.' + kind) || !supportsKind(raw[i], kind, args.count))
    )
      return []
    const { profileKey, modelId, configVersion } = model
    return [
      {
        id: profileKey,
        name: profileKey + ' · ' + modelId + ' · v' + configVersion + caption,
        expectedModel: { modelId, configVersion },
      },
    ]
  })
}
