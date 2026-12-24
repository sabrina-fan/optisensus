import type {
  AssetReference,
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
  if (asset.source !== 'fixture') return null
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

function directorNodeOf(document: LabDocument): LabNode {
  const node = document.nodes.find((entry) => entry.id === DIRECTOR_NODE_ID && entry.type === 'director')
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
    else media[index] = entry
  }
  return media
}

export function applyDirectorProject(document: LabDocument, project: DirectorProject): LabDocument {
  const nodes = document.nodes.map((node) =>
    node.id === DIRECTOR_NODE_ID
      ? { ...node, metadata: { ...node.metadata, directorProject: cloneJson(project) } }
      : node,
  )
  return {
    nodes,
    edges: document.edges.map((edge) => cloneJson(edge)),
    media: syncFixtureMedia(document, project),
  }
}

function assetReferenceOf(node: LabNode): AssetReference | undefined {
  const value = node.metadata.assetReference
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (
    typeof record.assetId !== 'string' ||
    typeof record.referenceId !== 'string' ||
    typeof record.versionLinkId !== 'string'
  ) {
    return undefined
  }
  return {
    assetId: record.assetId,
    referenceId: record.referenceId,
    versionLinkId: record.versionLinkId,
  }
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
    if (match) max = Math.max(max, Number(match[1]))
  }
  let next = max + 1
  while (document.nodes.some((node) => node.id === `director-shot-${next}`)) next += 1
  return next
}

function capturePosition(document: LabDocument, director: LabNode): { x: number; y: number } {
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
    captureId: `cap-${number}`,
    cameraId: camera.id,
    cameraName: camera.name,
    cameraIndex: project.cameras.findIndex((entry) => entry.id === camera.id) + 1,
    cameraAspectRatio: camera.aspectRatio,
    sourceAssets: snapshotSourceAssets(project),
    dataUrl: input.dataUrl,
  }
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
  const edge: LabEdge = {
    id: `edge-director-shot-${number}`,
    fromNodeId: director.id,
    fromPortId: 'out',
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
  const stored = parseDirectorProject(current.metadata.directorProject)
  if (stored.revision !== input.project.revision) {
    throw new Error(`导演台工程修订号不一致：期望 ${stored.revision}，收到 ${input.project.revision}`)
  }
  const { node, edge, media } = buildCaptureNode(document, input)
  const next: LabDocument = {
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
