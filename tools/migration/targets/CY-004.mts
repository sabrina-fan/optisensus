import { runAdapter } from '../adapter.mts'
import {
  resolvePairing,
  unmatchedScripts,
  validateScriptFileName,
  validateVideoFileName,
  type PairingInputVideo,
} from '../../../apps/api/src/script-pairing/matching.ts'

type Input = {
  videos: { name: string; choice?: PairingInputVideo['choice']; scriptId?: string }[]
  scripts: string[]
}

await runAdapter((input: Input) => {
  const videos: PairingInputVideo[] = input.videos.map(({ name, choice = 'auto', scriptId = null }) => {
    const video = validateVideoFileName(name)
    if (!video.ok) throw new Error(video.reason)
    return { id: name, stem: video.value.stem, choice, scriptId }
  })
  const scripts = input.scripts.map((name) => {
    const script = validateScriptFileName(name)
    if (!script.ok) throw new Error(script.reason)
    return { id: name, stem: script.value.stem }
  })
  const pairs = videos.map((video) => {
    const { status, scriptId } = resolvePairing(video, scripts, videos)
    return [status, scriptId]
  })
  return { pairs, unused: unmatchedScripts(videos, scripts).map((script) => script.id) }
})
