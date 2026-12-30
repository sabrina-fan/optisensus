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

// 只复制创作选项，不带订单、授权、媒体和对其他节点的引用。
export function settingsCopy(node: CanvasNode): CanvasNode {
  const metadata: CanvasNode['metadata'] = { status: 'idle' }
  for (const key of [
    'generationMode',
    'model',
    'size',
    'quality',
    'count',
    'imageOutputFormat',
    'cameraControl',
    'excludeUpstreamText',
    'seconds',
    'vquality',
    'mode',
    'negativePrompt',
    'multiShot',
    'shotType',
    'generateAudio',
    'watermark',
    'audioVoice',
    'audioSpeed',
    'audioFormat',
    'audioInstructions',
  ]) {
    if (Object.hasOwn(node.metadata, key)) metadata[key] = structuredClone(node.metadata[key])
  }
  for (const key of ['prompt', 'composerContent']) {
    const value = node.metadata[key]
    if (typeof value === 'string') metadata[key] = value.replace(/@\[node:[^\]]+\]/gu, '').trim()
  }
  return {
    ...node,
    id: crypto.randomUUID(),
    title: node.title.slice(0, 1980) + ' · 配置副本',
    position: { x: node.position.x + node.width + 36, y: node.position.y },
    metadata,
  }
}
