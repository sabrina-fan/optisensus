import { sample } from '../sample.mts'
import {
  normalizeStem,
  resolvePairing,
  type PairingInputVideo,
} from '../../../apps/api/src/script-pairing/matching.ts'
sample(([name, files, choice, scriptId]: [string, string[], PairingInputVideo['choice'], string | null]) => {
  const video = { id: name, stem: normalizeStem(name), choice, scriptId }
  const scripts = files.map((id) => ({ id, stem: normalizeStem(id) }))
  const result = resolvePairing(video, scripts, [video])
  return [result.status, result.scriptId]
})
