import type { DubSettings, PopostSpec, PopostVoice } from './popost-types.ts'
import type { ModelCapability } from './model-settings-types.ts'
export function defaultDub(): DubSettings {
  return { mode: 'compatible', scene: 'Audio', align: false, vadProfile: null, separationProfile: null }
}

export type DubPurpose = 'speech.vad' | 'audio.separation' | 'speech.synthesize'
export function availableProfiles(profiles: ModelCapability[], purpose: DubPurpose) {
  return profiles.filter(
    (p) =>
      p.purpose === purpose &&
      (purpose === 'speech.synthesize' || p.provider === 'volcengine-mediakit') &&
      p.available &&
      p.authorization.authorized &&
      p.authorization.state === 'active' &&
      (p.authorization.expiresAt === null || Date.parse(p.authorization.expiresAt) > Date.now()),
  )
}

export function requiredTools(d: DubSettings, volume: number, automatic: number, hasAudio: boolean) {
  const background = hasAudio && volume > 0
  return {
    separate: background && d.mode === 'separate',
    vad: (background && d.mode === 'compatible') || (hasAudio && d.align && automatic > 0),
  }
}

export function dubCost(d: DubSettings, volume: number, automatic: number, hasAudio: boolean) {
  const { separate, vad } = requiredTools(d, volume, automatic, hasAudio)
  const fees = []
  if (separate) fees.push('人声分离 1 次')
  if (vad) fees.push('人声检测 1 次')
  if (automatic) fees.push('旁白合成 ' + automatic + ' 镜')
  return fees
}

export function feeMessage(fees: string[]) {
  return fees.length
    ? '预计最多计费 ' +
        fees.join('、') +
        '。无原音轨跳过检测和分离，有效结果复用不重复收费。金额按实际用量结算。'
    : '不调用人声检测、分离或旁白合成。'
}

export function automaticCount(voice: PopostVoice, recordings: (string | null)[]) {
  return voice.enabled ? recordings.filter((id) => !id).length : 0
}

export function confirmPopost(spec: PopostSpec) {
  if (!spec.dub) return true
  const automatic = automaticCount(
    spec.voice,
    spec.scenes.map((s) => s.audioVersionId),
  )
  const fees = dubCost(spec.dub, spec.dub.volume, automatic, true)
  return !fees.length || window.confirm(feeMessage(fees) + '\n确认使用已保存的配音设置继续？')
}

export function voiceForSave(voice: PopostVoice, recordings: (string | null)[]) {
  if (voice.enabled && recordings.every(Boolean) && (!voice.voice || !voice.profileKey))
    return { enabled: false, voice: null, profileKey: null, parameters: {} }
  return voice
}

function appendAudioTiming(parts: string[], audio: object) {
  if (!('rate' in audio) || typeof audio.rate !== 'number') return
  if ('source' in audio && audio.source === 'synthesized') {
    parts.push('旁白 ' + audio.rate + ' 倍速')
    if ('delayMs' in audio && typeof audio.delayMs === 'number') parts.push('延迟 ' + audio.delayMs + ' 毫秒')
  } else if (audio.rate === 1) parts.push('实录原速')
  if ('spokenSeconds' in audio && typeof audio.spokenSeconds === 'number')
    parts.push(audio.spokenSeconds + ' 秒')
}

function appendVad(parts: string[], v: unknown) {
  if (!v || typeof v !== 'object') return
  if ('segments' in v && Array.isArray(v.segments) && 'coverage' in v && Array.isArray(v.coverage))
    parts.push('检测 ' + v.segments.length + ' 段，合并后 ' + v.coverage.length + ' 段')
}

export function timingSummary(audio: unknown, analysis: unknown) {
  const parts: string[] = []
  if (audio && typeof audio === 'object') appendAudioTiming(parts, audio)
  if (analysis && typeof analysis === 'object') {
    if ('hasAudio' in analysis && analysis.hasAudio === false) parts.push('原片无音轨')
    if ('separation' in analysis && analysis.separation) parts.push('已分离背景')
    if ('vad' in analysis) appendVad(parts, analysis.vad)
  }
  return parts.join(' · ')
}
