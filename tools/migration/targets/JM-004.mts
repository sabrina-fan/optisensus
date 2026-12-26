import { sample } from '../sample.mts'
import { parseTranscribeBody } from '../../../apps/api/src/jm/transcription-policy.ts'
sample(([mode, count]: ['chars' | 'terms', number]) => {
  const keywords =
    mode === 'chars' ? '甲'.repeat(count) : Array.from({ length: count }, (_, i) => '词' + i).join(',')
  const result = parseTranscribeBody({ modelProfileKey: 'speech-primary', keywords })
  if (!result.ok && result.code !== 'JM_TRANSCRIPTION_OPTIONS_INVALID') throw Error(result.code)
  return result.ok
})
