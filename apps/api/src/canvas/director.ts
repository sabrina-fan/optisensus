import { parseCanvasDocument } from './document.ts'
import { parseCanvasDirectorProject, type CanvasDirectorProject } from './director-project.ts'
import { cloneJsonObject } from './json.ts'
import { connectionViolation } from './media.ts'
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
} from './types.ts'
import { assertKeys, failDocument, identifierValue, integerAtLeast, plainRecord } from './validate.ts'

type CanvasDirectorDeriveBase = {
  sourceNodeId: string
  nodeId: string
  edgeId: string
  title: string
  media: CanvasMediaSummary
  position?: { x: number; y: number }
}

export type CanvasDirectorCaptureInput = CanvasDirectorDeriveBase & {
  capture: {
    captureId: string
    projectRevision: number
    cameraId: string
    width: number
    height: number
  }
}

type CanvasDirectorCaptureResult = {
  document: CanvasDocument
  node: CanvasNode
  edge: CanvasEdge
  media: CanvasMediaSummary
}

type CaptureSpec = {
  captureId: string
  projectRevision: number
  cameraId: string
  width: number
  height: number
}

function parseSpec(value: unknown): CaptureSpec {
  const record = plainRecord(value, '导演台取景参数', failDocument)
  assertKeys(
    record,
    ['captureId', 'projectRevision', 'cameraId', 'width', 'height'],
    [],
    '导演台取景参数',
    failDocument,
  )
  const width = integerAtLeast(record.width, '截图宽度', failDocument, 1)
  const height = integerAtLeast(record.height, '截图高度', failDocument, 1)
  if (width > 8192 || height > 8192) failDocument('截图尺寸超出上限 8192')
  return {
    captureId: identifierValue(record.captureId, '截图编号', failDocument),
    projectRevision: integerAtLeast(record.projectRevision, '导演台工程修订号', failDocument, 1),
    cameraId: identifierValue(record.cameraId, '截图机位 ID', failDocument),
    width,
    height,
  }
}

function directorSource(
  doc: CanvasDocument,
  nodeId: string,
): { source: CanvasNode; project: CanvasDirectorProject } {
  const source = doc.nodes.find((node) => node.id === nodeId)
  if (!source) failDocument(`来源节点不存在：${nodeId}`)
  if (source.type !== 'director') failDocument(`来源节点类型不支持该操作：${source.type}`)
  if (source.metadata.directorProject === undefined) {
    failDocument(`导演台节点缺少工程：${source.id}`)
  }
  return { source, project: parseCanvasDirectorProject(source.metadata.directorProject) }
}

function requireCaptureSlots(doc: CanvasDocument, input: CanvasDirectorCaptureInput): void {
  if (doc.nodes.some((node) => node.id === input.nodeId)) {
    failDocument(`节点 ID 重复：${input.nodeId}`)
  }
  if (doc.edges.some((edge) => edge.id === input.edgeId)) {
    failDocument(`连线 ID 重复：${input.edgeId}`)
  }
  if (doc.media.some((entry) => entry.storageKey === input.media.storageKey)) {
    failDocument(`媒体存储键重复：${input.media.storageKey}`)
  }
}

function validateCapture(
  doc: CanvasDocument,
  project: CanvasDirectorProject,
  input: CanvasDirectorCaptureInput,
  spec: CaptureSpec,
): void {
  requireCaptureSlots(doc, input)
  const media = plainRecord(input.media, '导演台截图媒体', failDocument)
  if (media.mimeType !== 'image/png') failDocument('导演台截图媒体必须是 image/png')
  integerAtLeast(media.bytes, '导演台截图字节数', failDocument, 1)
  if (spec.projectRevision !== project.revision) {
    failDocument(`导演台工程修订号不匹配：期望 ${project.revision}，收到 ${spec.projectRevision}`)
  }
  if (!project.cameras.some((camera) => camera.id === spec.cameraId)) {
    failDocument(`截图机位不存在：${spec.cameraId}`)
  }
  if (doc.nodes.some((node) => node.metadata.captureId === spec.captureId)) {
    failDocument(`截图编号重复：${spec.captureId}`)
  }
}

function outputPortOf(node: CanvasNode): CanvasNodePort {
  const outputs = node.ports.filter((port) => port.direction === 'output')
  const port = outputs.find((entry) => entry.id === 'out') ?? outputs[0]
  if (!port) failDocument(`来源节点缺少输出端口：${node.id}`)
  return port
}

function imagePorts(): CanvasNodePort[] {
  return [
    { id: 'in', direction: 'input', mediaType: 'image' },
    { id: 'out', direction: 'output', mediaType: 'image' },
  ]
}

function positionAfterOutputs(doc: CanvasDocument, source: CanvasNode): { x: number; y: number } {
  let y = source.position.y
  for (const edge of doc.edges) {
    if (edge.fromNodeId !== source.id) continue
    const target = doc.nodes.find((node) => node.id === edge.toNodeId)
    if (target) y = Math.max(y, target.position.y + target.height + 24)
  }
  return { x: source.position.x + source.width + 96, y }
}

function sourceAssetSnapshot(project: CanvasDirectorProject): CanvasJsonObject[] {
  const referenced = new Set(project.objects.map((object) => object.assetId))
  const snapshot: CanvasJsonObject[] = []
  for (const asset of project.assets) {
    if (!referenced.has(asset.id)) continue
    const entry: CanvasJsonObject = {
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      version: asset.version,
      source: asset.source,
    }
    if (asset.storageKey !== undefined) entry.storageKey = asset.storageKey
    if (asset.sha256 !== undefined) entry.sha256 = asset.sha256
    snapshot.push(entry)
  }
  return snapshot
}

function captureMetadata(
  source: CanvasNode,
  project: CanvasDirectorProject,
  input: CanvasDirectorCaptureInput,
  spec: CaptureSpec,
): CanvasJsonObject {
  const camera = project.cameras.find((entry) => entry.id === spec.cameraId)
  if (!camera) failDocument(`截图机位不存在：${spec.cameraId}`)
  const metadata: CanvasJsonObject = {
    status: 'success',
    storageKey: input.media.storageKey,
    mimeType: input.media.mimeType,
    bytes: input.media.bytes,
    naturalWidth: spec.width,
    naturalHeight: spec.height,
    derivedKind: 'director-capture',
    sourceNodeId: source.id,
    sourceDirectorSchema: project.schema,
    sourceDirectorVersion: project.version,
    sourceDirectorRevision: project.revision,
    captureId: spec.captureId,
    cameraId: camera.id,
    cameraName: camera.name,
    cameraIndex: project.cameras.findIndex((entry) => entry.id === camera.id) + 1,
    cameraAspectRatio: camera.aspectRatio,
    sourceAssets: sourceAssetSnapshot(project),
  }
  const sourceStorageKey = source.metadata.storageKey
  if (typeof sourceStorageKey === 'string' && sourceStorageKey.length > 0) {
    metadata.sourceStorageKey = sourceStorageKey
  }
  const assetReference = source.metadata.assetReference
  if (assetReference !== undefined) metadata.assetReference = cloneJsonObject(assetReference, failDocument)
  return metadata
}

export function captureDirectorFrame(
  documentInput: unknown,
  input: CanvasDirectorCaptureInput,
): CanvasDirectorCaptureResult {
  const doc = parseCanvasDocument(documentInput)
  const { source, project } = directorSource(doc, input.sourceNodeId)
  const spec = parseSpec(input.capture)
  validateCapture(doc, project, input, spec)
  const metadata = captureMetadata(source, project, input, spec)
  const ports = imagePorts()
  const fromPort = outputPortOf(source)
  const toPort = ports[0]!
  const node: CanvasNode = {
    id: input.nodeId,
    type: 'image',
    title: input.title,
    position: input.position ?? positionAfterOutputs(doc, source),
    width: 340,
    height: Math.min(400, Math.max(120, Math.round((340 * spec.height) / spec.width))),
    ports,
    metadata,
  }
  const violation = connectionViolation(source, fromPort, node, toPort)
  if (violation) failDocument(`非法连线：${violation}`)
  const edge: CanvasEdge = {
    id: input.edgeId,
    fromNodeId: source.id,
    fromPortId: fromPort.id,
    toNodeId: node.id,
    toPortId: toPort.id,
  }
  const document = parseCanvasDocument({
    ...doc,
    nodes: [...doc.nodes, node],
    edges: [...doc.edges, edge],
    media: [...doc.media, input.media],
  })
  const writtenNode = document.nodes.find((entry) => entry.id === node.id)
  const writtenEdge = document.edges.find((entry) => entry.id === edge.id)
  const writtenMedia = document.media.find((entry) => entry.storageKey === input.media.storageKey)
  if (!writtenNode || !writtenEdge || !writtenMedia) throw new Error('导演台截图写入失败')
  return { document, node: writtenNode, edge: writtenEdge, media: writtenMedia }
}
