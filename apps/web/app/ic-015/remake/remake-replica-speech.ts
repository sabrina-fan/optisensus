import { fetchModelCapabilities, modelSettingsBase } from '../../../lib/model-settings-client.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { requestJson } from '../../../lib/remake-http.ts'
import { asRecord } from '../../../lib/remake-values.ts'
import { sha256HexOf } from '../../../lib/upload-stream.ts'

export type SpeechSelection = { actorId: string; profile: ModelCapability }

function supportsAnalysis({ purpose, provider, modelId, capabilities }: ModelCapability) {
  if (purpose === 'speech.vad') {
    return (
      provider === 'volcengine-mediakit' &&
      modelId === 'detect-voice-activity' &&
      capabilities.includes('speech.vad')
    )
  }
  return (
    (purpose === 'speech.analyze' || purpose === 'speech.analysis') &&
    capabilities.includes('speech.analysis')
  )
}

function authorized(profile: ModelCapability) {
  const auth = profile.authorization
  return (
    profile.available &&
    auth.authorized &&
    auth.state === 'active' &&
    (auth.expiresAt === null || Date.parse(auth.expiresAt) > Date.now())
  )
}

export async function speechProfiles(workspaceId: string): Promise<SpeechSelection[]> {
  const profiles = await fetchModelCapabilities(modelSettingsBase(workspaceId, 'ic'))
  const session = await requestJson('/api/workbench', { signal: AbortSignal.timeout(5000) })
  const actorId = session.ok && asRecord(session.payload.user)?.id
  if (typeof actorId !== 'string' || !actorId) throw new Error('无法确认当前账号，请刷新后重试。')
  const counts = new Map<string, number>()
  for (const p of profiles) counts.set(p.profileKey, (counts.get(p.profileKey) ?? 0) + 1)
  return profiles
    .filter((p) => counts.get(p.profileKey) === 1 && supportsAnalysis(p) && authorized(p))
    .map((profile) => ({ actorId, profile }))
}

// 只保存待核请求键。刷新后同一账号、原空间、原素材和相同表单才能复用。
export async function speechOrder(workspaceId: string, selected: SpeechSelection, fingerprint: string) {
  const { actorId, profile } = selected
  const choices = await speechProfiles(workspaceId)
  const current = choices.find(
    (item) => item.actorId === actorId && item.profile.profileKey === profile.profileKey,
  )
  if (
    !current ||
    current.profile.purpose !== profile.purpose ||
    current.profile.provider !== profile.provider ||
    current.profile.modelId !== profile.modelId ||
    current.profile.configVersion !== profile.configVersion
  )
    throw new Error('账号或语音档案已变更，请刷新后重新选择。')
  const slot = 'ic015:speech:' + sha256HexOf(new TextEncoder().encode(JSON.stringify([actorId, fingerprint])))
  try {
    const key = sessionStorage.getItem(slot) ?? 'rmp-' + crypto.randomUUID()
    sessionStorage.setItem(slot, key)
    return {
      key,
      persistent: true,
      complete: () => {
        if (sessionStorage.getItem(slot) === key) sessionStorage.removeItem(slot)
      },
    }
  } catch {
    throw new Error('无法保存语音请求编号，请允许使用浏览器会话存储后重试。')
  }
}
