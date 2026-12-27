import { hypitPermission } from './hypit-policy.js'
import { assistantFail } from './errors.js'
import { MP005_PATTERNS } from '../mp-005-contract-base.js'
import { fields, identifier, invalidMedia } from './media-fields.js'

export const videoProperties = {
  nodeId: { type: 'string', minLength: 1, maxLength: 128 },
  question: { type: 'string', minLength: 1, maxLength: 2000 },
  detailed: { type: 'boolean' },
  startMs: { type: 'integer', minimum: 0 },
  endMs: { type: 'integer', minimum: 1 },
}
export function videoQuestion(data: Record<string, unknown>) {
  const { nodeId, question, detailed = false, startMs, endMs } = fields(data, Object.keys(videoProperties))
  if (
    typeof question !== 'string' ||
    !question.trim() ||
    question.length > 2000 ||
    question.includes('\0') ||
    /[\uD800-\uDFFF]/u.test(question) ||
    typeof detailed !== 'boolean'
  )
    return invalidMedia()
  const base = { nodeId: identifier(nodeId), question: question.trim(), detailed }
  return { ...base, ...range(startMs, endMs, detailed) }
}
function millis(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}
function range(startMs: unknown, endMs: unknown, detailed: boolean) {
  if (startMs === undefined && endMs === undefined) return { startMs: 0, endMs: undefined }
  if (!millis(startMs) || !millis(endMs) || endMs <= startMs || endMs - startMs > (detailed ? 16000 : 32000))
    return invalidMedia()
  return { startMs, endMs }
}

export function visionSelection(options: Record<string, unknown>) {
  const { profileKey, visionModel } = fields(options, ['profileKey', 'visionModel'])
  const {
    modelId,
    configVersion,
    review = false,
  } = fields(visionModel, ['modelId', 'configVersion', 'review'])
  if (
    typeof modelId !== 'string' ||
    !MP005_PATTERNS.modelId.test(modelId) ||
    typeof configVersion !== 'number' ||
    !Number.isSafeInteger(configVersion) ||
    configVersion < 1 ||
    typeof review !== 'boolean'
  )
    return invalidMedia()
  return { profileKey: identifier(profileKey), expectedModel: { modelId, configVersion }, review }
}

export function checkVideoGrant(
  input: {
    allowedTools?: readonly string[]
    videoAnalysisVersion?: number
    allowedNodeIds: readonly string[]
  },
  canvas: import('../canvas/index.js').CanvasProject,
) {
  if (input.videoAnalysisVersion === undefined && !input.allowedTools?.some(hypitPermission)) return
  if (input.videoAnalysisVersion !== undefined && input.videoAnalysisVersion !== canvas.version)
    assistantFail('ASSISTANT_CHANGE_STALE', '请刷新后重新选择视频')
  const ready = canvas.document.nodes.filter((n) => n.type === 'video' && n.metadata.status === 'success')
  if (!ready.some((n) => input.allowedNodeIds.includes(n.id)))
    assistantFail('ASSISTANT_TARGET_FORBIDDEN', '请授权已就绪的视频节点')
}
