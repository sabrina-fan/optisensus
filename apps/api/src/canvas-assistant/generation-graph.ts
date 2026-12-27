import type { projectChange } from './media-render.js'
import { assistantFail } from './errors.js'
import { isIdentifier } from '../access-policy.js'
import { maxContextNodes } from './catalog.js'
import { resolveApiUploadLimits } from '../upload-limits.js'
import { MP005_GENERATION_LIMITS, MP005_PATTERNS } from '../mp-005-contract-base.js'
import { artifactFileName, parseGenerationOutput } from '../mp-005-generation.js'
import type { CanvasDocument, CanvasNode, CanvasJsonObject } from '../canvas/index.js'
import { parseGuard } from './graph-context.js'
import { deniedMedia, invalidMedia } from './media-fields.js'
import { generationProperties } from './generation-fields.js'
import { digest } from './turn-key.js'
import type { GenerationArtifact, GenerationInput, GenerationExecution } from './generation-types.js'

function metadata({ args, req, profile }: GenerationInput, index: number): CanvasJsonObject {
  const meta: CanvasJsonObject = {
    prompt: args.prompt,
    sourceNodeIds: args.sourceNodeIds,
    excludeUpstreamText: true,
    mediaTurnKey: req.key,
    generationOutputIndex: index,
    status: 'idle',
    generationTool: req.name,
    provider: profile.provider,
    model: profile.modelId,
    profileKey: profile.profileKey,
    configVersion: profile.configVersion,
  }
  if (req.name === 'generate_image' || req.name === 'edit_image') meta.count = args.count ?? 1
  for (const key of ['size', 'seconds', 'generateAudio'] as const) {
    const value = args[key]
    if (value !== undefined) meta[key] = value
  }
  if (args.voice !== undefined) meta.audioVoice = args.voice
  if (args.instructions !== undefined) meta.audioInstructions = args.instructions
  return meta
}

function target(input: GenerationInput, index: number, x: number): CanvasNode {
  const { kind, args, req } = input
  return {
    id: 'gen_' + digest([req.key, index]),
    type: kind,
    title: args.title || Array.from(args.prompt.trim()).slice(0, 32).join(''),
    width: 340,
    height: 240,
    position: { x, y: index * 288 },
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: kind },
    ],
    metadata: metadata(input, index),
  }
}

function validAudio(a: GenerationArtifact) {
  return (
    ['audio/wav', 'audio/mpeg'].includes(a.mediaType) &&
    typeof a.digest === 'string' &&
    MP005_PATTERNS.digest.test(a.digest) &&
    Number.isSafeInteger(a.byteSize) &&
    a.byteSize > 0 &&
    typeof a.durationMs === 'number' &&
    Number.isSafeInteger(a.durationMs) &&
    a.durationMs > 0
  )
}
function failed(): never {
  return assistantFail('ASSISTANT_INVOCATION_FAILED', '生成结果缺失或归档版本无效')
}
function checkExecution(result: GenerationExecution, count: number) {
  const { artifacts, status, taskId } = result
  if (
    status !== 'succeeded' ||
    !isIdentifier(taskId) ||
    (result.usageId !== null && !isIdentifier(result.usageId)) ||
    !Array.isArray(artifacts) ||
    artifacts.length !== count
  )
    failed()
}
function checkResult({ kind }: GenerationInput, result: GenerationExecution, count: number) {
  checkExecution(result, count)
  const { artifacts } = result
  for (const item of artifacts) {
    if (!isIdentifier(item?.assetId) || !isIdentifier(item.versionId)) failed()
  }
  if (kind === 'audio') {
    if (count !== 1 || !validAudio(artifacts[0]!)) failed()
    return
  }
  const outputs = artifacts.map(({ assetId: _assetId, versionId, ...data }, index) => ({
    ...data,
    index,
    platformVersionId: versionId,
  }))
  if (!parseGenerationOutput({ kind, artifacts: outputs }, { kind, count })) failed()
}

function addMedia(node: CanvasNode, artifact: GenerationArtifact, result: GenerationExecution) {
  const {
    assetId,
    versionId,
    mediaType: mimeType,
    byteSize: bytes,
    digest: sha256,
    width,
    height,
    durationMs,
  } = artifact
  const storageKey = node.type + ':' + node.id
  const path = 'media/' + artifactFileName(node.id, mimeType === 'audio/mpeg' ? 'audio/mp3' : mimeType)
  node.metadata = {
    ...node.metadata,
    status: 'success',
    generationInvocationId: result.taskId,
    generationUsageId: result.usageId,
    assetReference: { assetId, versionId },
    storageKey,
    mimeType,
    bytes,
    sha256,
  }
  if (width !== undefined) node.metadata.naturalWidth = width
  if (height !== undefined) node.metadata.naturalHeight = height
  if (durationMs !== undefined) node.metadata.durationMs = durationMs
  return { storageKey, path, mimeType, bytes, sha256 }
}

function illegal(message: string): never {
  return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', message)
}

function sourcePorts({ req, args }: GenerationInput, doc: CanvasDocument) {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const allowed = new Set(req.allowedNodeIds)
  const sources = args.sourceNodeIds.map((id) => {
    if (!allowed.has(id)) deniedMedia()
    const node = byId.get(id)
    if (!node || !['text', 'image', 'panorama', 'audio', 'video'].includes(node.type))
      return illegal('生成来源节点无效')
    const outputs = node.ports.filter((p) => p.direction === 'output')
    const port = outputs.find((p) => p.id === 'out') ?? (outputs.length === 1 ? outputs[0] : undefined)
    if (!port || !['any', node.type === 'panorama' ? 'image' : node.type].includes(port.mediaType))
      return illegal('来源没有明确可用的媒体输出端口')
    return { fromNodeId: id, fromPortId: port.id, type: node.type }
  })
  if (req.name === 'edit_image' && !sources.some((s) => s.type === 'image' || s.type === 'panorama'))
    invalidMedia()
  return sources
}

function checkRequest({ req, kind, args }: GenerationInput) {
  const tools = {
    image: ['generate_image', 'edit_image'],
    audio: ['generate_audio'],
    video: ['generate_video'],
  }
  if (!tools[kind]?.includes(req.name)) invalidMedia()
  if (req.expectedVersion !== req.canvas.version) assistantFail('ASSISTANT_CHANGE_STALE', '画布版本已变化')
  if (!Array.isArray(args.sourceNodeIds) || args.sourceNodeIds.length > maxContextNodes) invalidMedia()
  if (!isIdentifier(req.key) || !args.prompt.trim()) invalidMedia()
}
function countOf(input: GenerationInput, imageLimit: number = MP005_GENERATION_LIMITS.maxCount) {
  checkRequest(input)
  const { kind, args } = input
  const count = args.count ?? 1
  const limit = kind === 'image' ? imageLimit : 1
  if (!Number.isSafeInteger(count) || count < 1 || count > limit) invalidMedia()
  return count
}

function reserveMedia(doc: CanvasDocument, nodes: CanvasNode[]) {
  for (const node of nodes) {
    const prefix = 'media/generated-' + node.id + '.'
    if (doc.media.some((m) => m.storageKey === node.type + ':' + node.id || m.path.startsWith(prefix)))
      illegal('生成媒体标识或路径冲突')
  }
}

// The normal canvas save body is bounded. Reserve space for IDs, hashes and dimensions
// before requesting media, without introducing placeholder assets into the proposal.
function checkCapacity(doc: CanvasDocument, reserved: number) {
  const bytes = Buffer.byteLength(JSON.stringify({ document: doc, expectedVersion: Number.MAX_SAFE_INTEGER }))
  if (bytes + reserved * 2048 > resolveApiUploadLimits({}).json) illegal('生成后将超过默认画布保存容量')
}

function project(
  input: GenerationInput,
  count: number,
  result: GenerationExecution | GenerationExecution[] | null,
  preview = false,
) {
  const { req } = input
  const { canvas } = req
  // Only the proposal's server-side grant can own the change.
  const grantId = req.grantId
  if (!isIdentifier(grantId)) deniedMedia()
  const beforeDocument = parseGuard(canvas.document)
  const sources = sourcePorts(input, beforeDocument)
  const x = beforeDocument.nodes.reduce((right, n) => Math.max(right, n.position.x + n.width + 48), 0)
  const nodes = Array.from({ length: count }, (_, index) => target(input, index, x))
  if (preview || result) reserveMedia(beforeDocument, nodes)
  const edges = nodes.flatMap((node) =>
    sources.map(({ fromNodeId, fromPortId }, referenceOrder) => ({
      id: 'edge_' + digest([node.id, fromNodeId]),
      fromNodeId,
      fromPortId,
      toNodeId: node.id,
      referenceOrder,
    })),
  )
  const generated = result
    ? nodes.map((node, i) => {
        if (!Array.isArray(result)) return addMedia(node, result.artifacts[i]!, result)
        const order = result[i]!
        return addMedia(node, order.artifacts[0]!, order)
      })
    : []
  const afterDocument = parseGuard({
    ...beforeDocument,
    media: [...beforeDocument.media, ...generated],
    autoTitlePending: false,
    nodes: [...beforeDocument.nodes, ...nodes],
    edges: [...beforeDocument.edges, ...edges],
  })
  checkCapacity(afterDocument, preview ? count : 0)
  const summary = result ? '添加 ' + count + ' 个生成结果' : '添加生成草稿'
  const operations = [{ tool: req.name, kind: 'write' as const, targetIds: nodes.map((n) => n.id), summary }]
  return {
    scope: { ...req.scope },
    canvasId: canvas.id,
    grantId,
    baseVersion: canvas.version,
    summary,
    operations,
    beforeDocument,
    afterDocument,
  }
}

export function validateGenerationGraph(input: GenerationInput): void {
  project(input, countOf(input), null, true)
}

export function generationGraph(
  input: GenerationInput,
  result: GenerationExecution | null,
): ReturnType<typeof projectChange> {
  if (result === null) {
    countOf(input, generationProperties.image.count.maximum)
    return project(input, 1, null)
  }
  const count = countOf(input)
  checkResult(input, result, count)
  return project(input, count, result)
}

export function validateImageBatch(input: GenerationInput) {
  if (input.kind !== 'image') invalidMedia()
  project(input, countOf(input, generationProperties.image.count.maximum), null, true)
}
export function imageBatchGraph(input: GenerationInput, orders: GenerationExecution[]) {
  if (
    input.kind !== 'image' ||
    !orders.length ||
    orders.length > countOf(input, generationProperties.image.count.maximum)
  )
    invalidMedia()
  for (const order of orders) checkResult(input, order, 1)
  return project(input, orders.length, orders)
}
