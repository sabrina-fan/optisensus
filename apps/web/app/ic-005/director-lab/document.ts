import { sampleMotion } from './motion.ts'
import type {
  CaptureMetadata,
  DirectorAsset,
  DirectorCamera,
  DirectorProject,
  LabDocument,
  LabEdge,
  LabMedia,
  LabNode,
  LabPort,
} from './model.ts'
import {
  DIRECTOR_ASSET_REFERENCE,
  DIRECTOR_NODE_ID,
  DIRECTOR_SCHEMA,
  DIRECTOR_TITLE,
  cloneJson,
} from './model.ts'
import { defaultProject, snapshotSourceAssets } from './project.ts'
import { parseDirectorProject } from './validation.ts'

export type DirectorCaptureWrite = {
  frame?: number | undefined
  project: DirectorProject
  cameraId: string
  width: number
  height: number
  dataUrl: string
  bytes: number
  sha256: string
}

export type DirectorCaptureResult = {
  document: LabDocument
  node: LabNode
  edge: LabEdge
  media: LabMedia
}

const PNG_PREFIX = 'data:image/png;base64,'

function anyPorts(): LabPort[] {
  return [
    { id: 'in', direction: 'input', mediaType: 'any' },
    { id: 'out', direction: 'output', mediaType: 'any' },
  ]
}

function imagePorts(): LabPort[] {
  return [
    { id: 'in', direction: 'input', mediaType: 'image' },
    { id: 'out', direction: 'output', mediaType: 'image' },
  ]
}

function fixtureMedia(asset: DirectorAsset): LabMedia | null {
  if (asset.source === 'local') return null
  if (
    asset.storageKey === undefined ||
    asset.sourceRef === undefined ||
    asset.bytes === undefined ||
    asset.mimeType === undefined
  ) {
    return null
  }
  return {
    storageKey: asset.storageKey,
    path: asset.sourceRef.replace(/^\/+/, ''),
    mimeType: asset.mimeType,
    bytes: asset.bytes,
    ...(asset.sha256 === undefined ? {} : { sha256: asset.sha256 }),
  }
}

export function createInitialDocument(): LabDocument {
  const project = defaultProject()
  const media: LabMedia[] = []
  for (const asset of project.assets) {
    const entry = fixtureMedia(asset)
    if (entry) media.push(entry)
  }
  return {
    nodes: [
      {
        id: DIRECTOR_NODE_ID,
        type: 'director',
        title: DIRECTOR_TITLE,
        position: { x: 120, y: 96 },
        width: 360,
        height: 260,
        ports: anyPorts(),
        metadata: {
          status: 'success',
          directorProject: cloneJson(project),
          assetReference: cloneJson(DIRECTOR_ASSET_REFERENCE),
        },
      },
    ],
    edges: [],
    media,
  }
}

export function directorNodeOf(document: LabDocument): LabNode {
  const node = document.nodes.find(
    (entry) => entry.id === (document.directorId ?? DIRECTOR_NODE_ID) && entry.type === 'director',
  )
  if (!node) throw new Error('导演台节点不存在')
  return node
}

export function projectOf(document: LabDocument): DirectorProject {
  const node = directorNodeOf(document)
  return parseDirectorProject(node.metadata.directorProject)
}

export function isCaptureNode(node: LabNode): boolean {
  return node.type === 'image' && node.metadata.derivedKind === 'director-capture'
}

function syncFixtureMedia(document: LabDocument, project: DirectorProject): LabMedia[] {
  const media = document.media.map((entry) => cloneJson(entry))
  for (const asset of project.assets) {
    const entry = fixtureMedia(asset)
    if (!entry) continue
    const index = media.findIndex((item) => item.storageKey === entry.storageKey)
    if (index < 0) media.push(entry)
    else if (document.directorId && media[index]?.sha256 !== entry.sha256) {
      throw new Error('画布已有同名但内容不同的模型媒体')
    } else if (!document.directorId) media[index] = entry
  }
  return media
}

function detachUnusedModels(document: LabDocument, director: LabNode, project: DirectorProject) {
  const slots = Object.keys(director.metadata).filter((key) => key.startsWith('files:model-'))
  if (!slots.length) return document
  const removed = new Set<string>()
  const keys = new Set<string>()
  for (const key of slots) {
    const id = key.slice('files:'.length)
    if (project.assets.some((a) => a.sourceRef === 'project-model:' + id)) continue
    delete director.metadata[key]
    if (document.nodes.some((n) => n.type === 'director' && Object.hasOwn(n.metadata, key))) continue
    const node = document.nodes.find((n) => n.id === id && n.type === 'model')
    if (!node) continue
    removed.add(id)
    if (typeof node.metadata.storageKey === 'string') keys.add(node.metadata.storageKey)
  }
  const nodes = document.nodes.filter((n) => !removed.has(n.id))
  const media = document.media.filter(
    (m) => !keys.has(m.storageKey) || nodes.some((n) => n.metadata.storageKey === m.storageKey),
  )
  return { ...document, nodes, media }
}
export function applyDirectorProject(document: LabDocument, project: DirectorProject): LabDocument {
  const director = directorNodeOf(document)
  const nodes = document.nodes.map((node) =>
    node.id === director.id
      ? { ...node, metadata: { ...node.metadata, directorProject: cloneJson(project) } }
      : node,
  )
  const next = {
    ...document,
    nodes,
    edges: document.edges.map((edge) => cloneJson(edge)),
    media: syncFixtureMedia(document, project),
  }
  return detachUnusedModels(next, directorNodeOf(next), project)
}

function assetReferenceOf(node: LabNode): CaptureMetadata['assetReference'] {
  const value = node.metadata.assetReference
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const { assetId, referenceId, versionLinkId, versionId } = record
  if (typeof assetId !== 'string' || typeof referenceId !== 'string') return undefined
  if (typeof versionLinkId === 'string') return { ...cloneJson(record), assetId, referenceId, versionLinkId }
  if (typeof versionId === 'string') return { ...cloneJson(record), assetId, referenceId, versionId }
  return undefined
}

function requireInteger(value: number, label: string, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`截图写回失败：${label}无效`)
  }
}

function validateCaptureInput(input: DirectorCaptureWrite): void {
  if (!input.dataUrl.startsWith(PNG_PREFIX) || input.dataUrl.length <= PNG_PREFIX.length + 16) {
    throw new Error('截图写回失败：不是有效的 PNG 数据')
  }
  requireInteger(input.width, '宽度', 1, 8192)
  requireInteger(input.height, '高度', 1, 8192)
  requireInteger(input.bytes, '字节数', 1, Number.MAX_SAFE_INTEGER)
  if (!/^[0-9a-f]{64}$/u.test(input.sha256)) throw new Error('截图写回失败：摘要无效')
}

function nextCaptureNumber(document: LabDocument): number {
  let max = 0
  for (const node of document.nodes) {
    const match = /^director-shot-(\d+)$/u.exec(node.id)
    if (match && Number.isSafeInteger(Number(match[1]) + 1)) max = Math.max(max, Number(match[1]))
  }
  let next = max + 1
  while (
    document.nodes.some(
      (node) => node.id === `director-shot-${next}` || node.metadata.captureId === `cap-${next}`,
    ) ||
    document.edges.some((edge) => edge.id === `edge-director-shot-${next}`) ||
    document.media.some(
      (entry) =>
        entry.storageKey === `director:shot-${next}` ||
        entry.path === `director/shots/director-shot-${next}.png`,
    )
  ) {
    next += 1
    if (!Number.isSafeInteger(next)) throw new Error('截图编号超出范围')
  }
  return next
}

export function capturePosition(document: LabDocument, director: LabNode): { x: number; y: number } {
  let y = director.position.y
  for (const edge of document.edges) {
    if (edge.fromNodeId !== director.id) continue
    const target = document.nodes.find((node) => node.id === edge.toNodeId)
    if (target) y = Math.max(y, target.position.y + target.height + 24)
  }
  return { x: director.position.x + director.width + 96, y }
}

function buildCaptureMetadata(options: {
  director: LabNode
  project: DirectorProject
  camera: DirectorCamera
  input: DirectorCaptureWrite
  number: number
}): CaptureMetadata {
  const { director, project, camera, input, number } = options
  const metadata: CaptureMetadata = {
    status: 'success',
    storageKey: `director:shot-${number}`,
    mimeType: 'image/png',
    bytes: input.bytes,
    sha256: input.sha256,
    naturalWidth: input.width,
    naturalHeight: input.height,
    derivedKind: 'director-capture',
    sourceNodeId: director.id,
    sourceDirectorSchema: DIRECTOR_SCHEMA,
    sourceDirectorVersion: 1,
    sourceDirectorRevision: project.revision,
    ...(input.frame === undefined ? {} : { sourceFrame: input.frame }),
    captureId: `cap-${number}`,
    cameraId: camera.id,
    cameraName: camera.name,
    sourceCamera: cloneJson(camera),
    cameraIndex: project.cameras.findIndex((entry) => entry.id === camera.id) + 1,
    cameraAspectRatio: camera.aspectRatio,
    sourceAssets: snapshotSourceAssets(project),
    dataUrl: input.dataUrl,
  }
  const sourceKey = director.metadata.storageKey
  if (typeof sourceKey === 'string' && sourceKey.length > 0) metadata.sourceStorageKey = sourceKey
  const reference = assetReferenceOf(director)
  if (reference) metadata.assetReference = reference
  return metadata
}

function buildCaptureNode(
  document: LabDocument,
  input: DirectorCaptureWrite,
): {
  node: LabNode
  edge: LabEdge
  media: LabMedia
} {
  const director = directorNodeOf(document)
  const camera = input.project.cameras.find((entry) => entry.id === input.cameraId)
  if (!camera) throw new Error(`机位不存在：${input.cameraId}`)
  const number = nextCaptureNumber(document)
  const metadata = buildCaptureMetadata({ director, project: input.project, camera, input, number })
  const node: LabNode = {
    id: `director-shot-${number}`,
    type: 'image',
    title: `${camera.name}-截图.png`,
    position: capturePosition(document, director),
    width: 340,
    height: Math.min(400, Math.max(120, Math.round((340 * input.height) / input.width))),
    ports: imagePorts(),
    metadata: { ...metadata },
  }
  const output = director.ports.find(
    (port) => port.direction === 'output' && (port.mediaType === 'any' || port.mediaType === 'image'),
  )
  if (!output) throw new Error('导演台节点没有可连接图片的输出端口')
  const edge: LabEdge = {
    id: `edge-director-shot-${number}`,
    fromNodeId: director.id,
    fromPortId: output.id,
    toNodeId: node.id,
    toPortId: 'in',
  }
  const media: LabMedia = {
    storageKey: metadata.storageKey,
    path: `director/shots/director-shot-${number}.png`,
    mimeType: 'image/png',
    bytes: input.bytes,
    sha256: input.sha256,
  }
  return { node, edge, media }
}

export function appendDirectorCapture(
  document: LabDocument,
  input: DirectorCaptureWrite,
): DirectorCaptureResult {
  validateCaptureInput(input)
  const current = directorNodeOf(document)
  const stored = sampleMotion(parseDirectorProject(current.metadata.directorProject), input.frame ?? 0)
  if (stored.revision !== input.project.revision) {
    throw new Error(`导演台工程修订号不一致：期望 ${stored.revision}，收到 ${input.project.revision}`)
  }
  if (JSON.stringify(stored) !== JSON.stringify(input.project)) throw new Error('导演台工程内容不一致')
  const { node, edge, media } = buildCaptureNode(document, input)
  const next: LabDocument = {
    ...document,
    nodes: [...document.nodes.map((item) => cloneJson(item)), node],
    edges: [...document.edges.map((item) => cloneJson(item)), edge],
    media: [...document.media.map((item) => cloneJson(item)), media],
  }
  const writtenNode = next.nodes.find((entry) => entry.id === node.id)
  const writtenEdge = next.edges.find((entry) => entry.id === edge.id)
  const writtenMedia = next.media.find((entry) => entry.storageKey === media.storageKey)
  if (!writtenNode || !writtenEdge || !writtenMedia) throw new Error('导演台截图写入失败')
  return { document: next, node: writtenNode, edge: writtenEdge, media: writtenMedia }
}

// 暂存图只捕获拍摄快照。写回时按当下画布分配节点编号与位置，保留新机位和场景。
export function prepareShot(document: LabDocument, input: DirectorCaptureWrite) {
  validateCaptureInput(input)
  const director = directorNodeOf(document)
  const original = sampleMotion(projectOf(document), input.frame ?? 0)
  if (original.revision !== input.project.revision) throw new Error('取景版本已变化')
  const camera = original.cameras.find((c) => c.id === input.cameraId)
  if (!camera) throw new Error('所选机位不存在')
  const expected = {
    ...input.project,
    cameras: input.project.cameras.map((c) =>
      c.id === camera.id ? { ...c, transform: camera.transform } : c,
    ),
  }
  if (JSON.stringify(expected) !== JSON.stringify(original)) throw new Error('取景来源已变化')
  const source = assetReferenceOf(director)
  return (target: LabDocument) => {
    const current = directorNodeOf(target)
    if (current.id !== director.id || JSON.stringify(assetReferenceOf(current)) !== JSON.stringify(source))
      throw new Error('来源导演台已更换，请重新取景')
    return buildCaptureNode(target, input)
  }
}
