import { parseCanvasDocument } from './document.ts'
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
} from './types.ts'

type DepthMediaWriteback = {
  readonly storageKey: string
  readonly path: string
  readonly mimeType: 'video/x-msvideo'
  readonly bytes: number
  readonly sha256: string
}

type DepthVideoWriteback = {
  readonly bytes: number
  readonly sha256: string
  readonly width: number
  readonly height: number
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly durationMs: number
}

type DepthTrajectoryWriteback = {
  readonly algorithm: 'depth-centroid-v1' | 'depth-lk-v1'
  readonly sourceFrameCount: number
  readonly trackedFrames: number
  readonly frameIntervalMs: number
  readonly cameraCompensated: boolean
  readonly keys: readonly {
    readonly frameIndex: number
    readonly dx: number
    readonly dy: number
    readonly weight: number
    readonly angle: number
  }[]
}

export type ApplyDepthWritebackInput = {
  readonly document: CanvasDocument
  readonly projectId: string
  readonly jobId: string
  readonly sourceNodeId: string
  readonly depthVideo: DepthVideoWriteback
  readonly trajectory: DepthTrajectoryWriteback
}

export type AppliedDepthWriteback = {
  readonly document: CanvasDocument
  readonly nodeIds: { readonly video: string; readonly trajectory: string }
  readonly edgeIds: { readonly source: string; readonly trajectory: string }
  readonly media: DepthMediaWriteback
}

const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const VIDEO_ID_PREFIX = 'depth-video-'
const TRAJECTORY_ID_PREFIX = 'depth-trajectory-'

function invalid(message: string): never {
  throw new Error(message)
}

function outputPortOf(source: CanvasNode): CanvasNodePort {
  const port =
    source.ports.find((item) => item.direction === 'output' && item.id === 'out') ??
    source.ports.find((item) => item.direction === 'output')
  if (port === undefined) invalid(`来源视频节点缺少输出端口：${source.id}`)
  return port
}

function portsOf(mediaType: 'video' | 'any'): CanvasNodePort[] {
  return [
    { id: 'in', direction: 'input', mediaType },
    { id: 'out', direction: 'output', mediaType },
  ]
}

function identifierOf(value: string, message: string): string {
  if (!ID_PATTERN.test(value)) invalid(message)
  return value
}

function ensureUnique(
  document: CanvasDocument,
  nodeIds: readonly string[],
  edgeIds: readonly string[],
  storageKey: string,
): void {
  for (const id of nodeIds) {
    if (document.nodes.some((node) => node.id === id)) invalid(`深度回写节点 ID 已存在：${id}`)
  }
  for (const id of edgeIds) {
    if (document.edges.some((edge) => edge.id === id)) invalid(`深度回写连线 ID 已存在：${id}`)
  }
  if (document.media.some((entry) => entry.storageKey === storageKey)) {
    invalid(`深度回写媒体已存在：${storageKey}`)
  }
}

function mediaSummary(input: ApplyDepthWritebackInput): DepthMediaWriteback {
  return {
    storageKey: identifierOf(`depth_video:${input.jobId}`, '深度回写媒体标识无效'),
    path: `projects/${identifierOf(input.projectId, '深度回写项目标识无效')}/depth/${identifierOf(input.jobId, '深度回写任务标识无效')}.avi`,
    mimeType: 'video/x-msvideo',
    bytes: input.depthVideo.bytes,
    sha256: input.depthVideo.sha256,
  }
}

function videoMetadata(
  source: CanvasNode,
  input: ApplyDepthWritebackInput,
  media: DepthMediaWriteback,
): CanvasJsonObject {
  const sourceStorageKey = source.metadata.storageKey
  return {
    derivedKind: 'depth-video',
    status: 'success',
    storageKey: media.storageKey,
    mimeType: media.mimeType,
    bytes: media.bytes,
    sha256: media.sha256,
    jobId: input.jobId,
    sourceNodeId: source.id,
    ...(typeof sourceStorageKey === 'string' ? { sourceStorageKey } : {}),
    width: input.depthVideo.width,
    height: input.depthVideo.height,
    frameCount: input.depthVideo.frameCount,
    frameIntervalMs: input.depthVideo.frameIntervalMs,
    durationMs: input.depthVideo.durationMs,
  }
}

function trajectoryMetadata(source: CanvasNode, input: ApplyDepthWritebackInput): CanvasJsonObject {
  return {
    derivedKind: 'depth-trajectory',
    status: 'success',
    jobId: input.jobId,
    sourceNodeId: source.id,
    algorithm: input.trajectory.algorithm,
    sourceFrameCount: input.trajectory.sourceFrameCount,
    trackedFrames: input.trajectory.trackedFrames,
    frameIntervalMs: input.trajectory.frameIntervalMs,
    cameraCompensated: input.trajectory.cameraCompensated,
    keys: input.trajectory.keys.map((key) => ({ ...key })),
  }
}

function titleOf(source: CanvasNode, suffix: string): string {
  const base = source.title.slice(0, 1900)
  return `${base} ${suffix}`
}

function buildNodes(
  source: CanvasNode,
  input: ApplyDepthWritebackInput,
  media: DepthMediaWriteback,
): { video: CanvasNode; trajectory: CanvasNode } {
  const video: CanvasNode = {
    id: `${VIDEO_ID_PREFIX}${input.jobId}`,
    type: 'video',
    title: titleOf(source, '深度视频'),
    position: { x: source.position.x + source.width + 96, y: source.position.y },
    width: 340,
    height: 192,
    ports: portsOf('video'),
    metadata: videoMetadata(source, input, media),
  }
  const trajectory: CanvasNode = {
    id: `${TRAJECTORY_ID_PREFIX}${input.jobId}`,
    type: 'config',
    title: titleOf(source, '运动轨迹'),
    position: { x: video.position.x + 340 + 96, y: video.position.y },
    width: 340,
    height: 180,
    ports: portsOf('any'),
    metadata: trajectoryMetadata(source, input),
  }
  return { video, trajectory }
}

function buildEdges(
  source: CanvasNode,
  sourcePort: CanvasNodePort,
  nodes: { video: CanvasNode; trajectory: CanvasNode },
  jobId: string,
): { source: CanvasEdge; trajectory: CanvasEdge } {
  return {
    source: {
      id: `${VIDEO_ID_PREFIX}edge-${jobId}`,
      fromNodeId: source.id,
      fromPortId: sourcePort.id,
      toNodeId: nodes.video.id,
      toPortId: 'in',
    },
    trajectory: {
      id: `${TRAJECTORY_ID_PREFIX}edge-${jobId}`,
      fromNodeId: nodes.video.id,
      fromPortId: 'out',
      toNodeId: nodes.trajectory.id,
      toPortId: 'in',
    },
  }
}

export function applyDepthWriteback(input: ApplyDepthWritebackInput): AppliedDepthWriteback {
  const source = input.document.nodes.find((node) => node.id === input.sourceNodeId)
  if (source === undefined) invalid(`来源视频节点不存在：${input.sourceNodeId}`)
  if (source.type !== 'video') invalid('深度回写仅支持视频来源节点')
  const sourcePort = outputPortOf(source)
  const media = mediaSummary(input)
  const nodes = buildNodes(source, input, media)
  const edges = buildEdges(source, sourcePort, nodes, input.jobId)
  ensureUnique(
    input.document,
    [nodes.video.id, nodes.trajectory.id],
    [edges.source.id, edges.trajectory.id],
    media.storageKey,
  )
  const summary: CanvasMediaSummary = {
    storageKey: media.storageKey,
    path: media.path,
    mimeType: media.mimeType,
    bytes: media.bytes,
    sha256: media.sha256,
  }
  const document = parseCanvasDocument({
    ...input.document,
    nodes: [...input.document.nodes, nodes.video, nodes.trajectory],
    edges: [...input.document.edges, edges.source, edges.trajectory],
    media: [...input.document.media, summary],
  })
  return {
    document,
    nodeIds: { video: nodes.video.id, trajectory: nodes.trajectory.id },
    edgeIds: { source: edges.source.id, trajectory: edges.trajectory.id },
    media,
  }
}
