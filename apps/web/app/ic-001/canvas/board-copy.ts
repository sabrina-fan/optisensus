import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
const transient = [
  'taskId',
  'generationInvocationId',
  'generationOutputIndex',
  'imageEdit',
  'orderId',
  'requestId',
  'usageId',
  'importRequestId',
  'jobId',
  'generationTaskId',
  'synthesisId',
  'reservationId',
  'generationOrder',
  'generationRequestId',
  'batchId',
  'batchTaskIds',
]
function remap(value: unknown, key: string, ids: Map<string, string>): unknown {
  if (typeof value === 'string') {
    if (/nodeIds?$/iu.test(key)) return ids.get(value) ?? value
    if (key === 'composerContent')
      return value.replace(/@\[node:([^\]]+)\]/gu, (token: string, id: string) =>
        ids.has(id) ? '@[node:' + ids.get(id) + ']' : token,
      )
  }
  if (Array.isArray(value)) return value.map((item: unknown) => remap(item, key, ids))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v, k, ids)]))
  return value
}
export function copyMetadata(node: CanvasNode, ids: Map<string, string>) {
  const metadata = { ...node.metadata }
  for (const key of transient) delete metadata[key]
  if (
    ['loading', 'pending', 'queued', 'running', 'processing', 'generating'].includes(String(metadata.status))
  )
    metadata.status = 'idle'
  const group = ids.get(String(metadata.groupId))
  if (group) metadata.groupId = group
  else delete metadata.groupId
  for (const [key, value] of Object.entries(metadata)) metadata[key] = remap(value, key, ids)
  return metadata
}
