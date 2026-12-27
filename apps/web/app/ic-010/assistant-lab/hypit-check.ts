import { asRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import { positive, mediaId } from '../../../lib/hypit-media.ts'
import type { AssistantToolResult } from './assistant-types.ts'
type CheckTurn = { tool?: AssistantToolResult; canvasVersion: number }

function verifiedCheck(turn?: CheckTurn) {
  if (turn?.tool?.name !== 'hypit_build_svml') return false
  const result = asRecord(turn.tool.result)
  return result?.status === 'succeeded' && result.checkOnly === true && positive(result.outputs)
}
export function checkedSource(key: string, input: JsonRecord | undefined, turn?: CheckTurn) {
  if (!verifiedCheck(turn) || input?.turnKey !== key || !mediaId(key)) return
  const { projectId, expectedVersion } = input
  const images = checkedImages(input.images)
  if (!mediaId(projectId) || !positive(expectedVersion) || !images) return
  if (expectedVersion !== turn?.canvasVersion) return
  return { turnKey: key, projectId, expectedVersion, images }
}
function checkedImages(input: unknown) {
  const images = asRecord(input)
  if (!images || Object.keys(images).length > 8) return
  const result: Record<string, string> = {}
  for (const [name, id] of Object.entries(images)) {
    if (!/^[\w-]+\.(png|jpe?g|webp)$/u.test(name) || !mediaId(id)) return
    result[name] = id
  }
  return result
}
export type Checked = NonNullable<ReturnType<typeof checkedSource>>
