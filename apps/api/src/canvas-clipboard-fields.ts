import type { CanvasJson, CanvasNode } from './canvas/index.ts'

const authoring = new Set([
  'content',
  'prompt',
  'composerContent',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'textAlign',
  'color',
  'backgroundColor',
  'groupId',
  'freeResize',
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
  'aspectRatio',
  'resolution',
  'duration',
  'seed',
  'panoramaProjection',
  'panoramaView',
  'directorProject',
  'videoEdit',
  'fps',
  'frameIndex',
  'timeSeconds',
  'derivedKind',
  'assetReference',
  'sourceAssetReference',
  'sourceAssets',
  'storageKey',
  'sourceStorageKey',
  'originalStorageKey',
  'mimeType',
])
const transientKeys = new Set([
  'assetId',
  'versionId',
  'versionLinkId',
  'referenceId',
  'holderId',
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
  'dataUrl',
  'signedUrl',
  'downloadUrl',
  'previewUrl',
  'blobUrl',
  'objectUrl',
  'assetState',
])
const sensitiveKey =
  /secret|token|password|credential|authorization|api[_-]?key|access[_-]?key|cookie|signature|presign|error|stack|trace|exception|cause|base64|cache|taskId|resultUrl|privateKey|providerKey|binary|buffer/iu
const sensitiveUrl = /(?:data:[^,\s]*,|blob:|file:|Bearer\s|__optisensus_clipboard_)/iu
const signedUrl =
  /https?:\/\/[^\s]+[?&](?:x-amz-[^=]+|sig|signature|token|expires|access_token|x-goog-signature)=/iu
const runningStatus = new Set(['loading', 'pending', 'queued', 'running', 'processing', 'generating'])

export function sensitiveValue(key: string, value: CanvasJson): boolean {
  if (typeof value !== 'string') return false
  if (sensitiveUrl.test(value) || signedUrl.test(value)) return true
  return /url|uri|href|endpoint|download|preview/iu.test(key) && /^https?:\/\//iu.test(value)
}

export function authoringFields(node: CanvasNode) {
  const fields = Object.fromEntries(
    Object.entries(node.metadata).filter(([key]) => authoring.has(key) || /nodeIds?$/iu.test(key)),
  )
  if (node.type === 'config' && typeof fields.composerContent === 'string' && Object.hasOwn(fields, 'prompt'))
    fields.prompt = fields.composerContent
  return { ...fields, status: 'idle' }
}
export function omitField(key: string, inDirector: boolean) {
  if (key === '__proto__' || sensitiveKey.test(key)) return true
  if (transientKeys.has(key)) return !(inDirector && key === 'assetId')
  return !inDirector && (key === 'sha256' || key === 'bytes')
}
export function idleStatus(key: string, raw: unknown) {
  return key === 'status' && typeof raw === 'string' && runningStatus.has(raw)
}
