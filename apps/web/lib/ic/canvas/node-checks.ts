import { asRecord } from '../../identity-client.ts'
import { field } from './canvas-node-plan.ts'
export function matchesParameters(expected: unknown, actual: unknown) {
  const parameters = asRecord(actual)
  return parameters && Object.entries(asRecord(expected) ?? {}).every(([k, v]) => parameters[k] === v)
}

function referenceType(role: unknown) {
  if (role === 'audio_reference') return 'audio/'
  if (role === 'video_reference') return 'video/'
  return 'image/'
}
export function matchesReferences(expected: unknown, actual: unknown) {
  if (!Array.isArray(expected) || !Array.isArray(actual) || actual.length !== expected.length) return false
  return expected.every((item, index) => {
    const ref = asRecord(item)
    const checked = asRecord(actual[index])
    if (!ref || !checked || !field(checked.mediaType).startsWith(referenceType(ref.role))) return false
    return ['role', 'assetId', 'versionId'].every((k) => ref[k] === checked[k])
  })
}
