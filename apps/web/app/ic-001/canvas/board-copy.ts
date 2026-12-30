import { draftFields, nodeDraft, composerDraft } from './node-prompt.ts'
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
function remapMentions(value: string, ids: Map<string, string>) {
  return value.replace(/@\[node:([^\]]+)\]/gu, (token: string, id: string) =>
    ids.has(id) ? '@[node:' + ids.get(id) + ']' : token,
  )
}

function remap(value: unknown, key: string, ids: Map<string, string>): unknown {
  if (typeof value === 'string') {
    if (/nodeIds?$/iu.test(key)) return ids.get(value) ?? value
    if (key === 'composerContent') return remapMentions(value, ids)
  }
  if (Array.isArray(value)) return value.map((item: unknown) => remap(item, key, ids))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v, k, ids)]))
  return value
}
function copyPrompt(node: CanvasNode, transform: (value: string) => string) {
  if (node.type === 'config') {
    if (composerDraft(node) === undefined && typeof node.metadata.prompt !== 'string') return {}
    return draftFields(node, transform(nodeDraft(node)))
  }
  const fields: CanvasNode['metadata'] = {}
  for (const key of ['prompt', 'composerContent']) {
    const value = node.metadata[key]
    if (typeof value === 'string') fields[key] = transform(value)
  }
  return fields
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
  for (const [key, value] of Object.entries(metadata)) {
    if (node.type === 'config' && (key === 'prompt' || key === 'composerContent')) continue
    metadata[key] = remap(value, key, ids)
  }
  if (node.type === 'config')
    Object.assign(
      metadata,
      copyPrompt(node, (value) => remapMentions(value, ids)),
    )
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
  Object.assign(
    metadata,
    copyPrompt(node, (value) => value.replace(/@\[node:[^\]]+\]/gu, '').trim()),
  )
  return {
    ...node,
    id: crypto.randomUUID(),
    title: node.title.slice(0, 1980) + ' · 配置副本',
    position: { x: node.position.x + node.width + 36, y: node.position.y },
    metadata,
  }
}
