import { createHash } from 'node:crypto'
import { buildZip, type ZipEntrySpec } from './imports-zip-builder.mts'

export type CanvasArchiveMediaSpec = {
  storageKey: string
  path: string
  mimeType: string
  bytes: Buffer
}

export type CanvasArchiveFixtureOptions = {
  omit?: readonly string[]
  corruptDigest?: boolean
  invalidConnection?: boolean
}

function sha256Hex(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function syntheticMedia(): CanvasArchiveMediaSpec[] {
  return [
    {
      storageKey: 'video:one',
      path: 'projects/legacy/files/video_one.mp4',
      mimeType: 'video/mp4',
      bytes: Buffer.from('synthetic-ic001b-video-bytes-001', 'utf8'),
    },
    {
      storageKey: 'audio:two',
      path: 'projects/legacy/files/audio_two.wav',
      mimeType: 'audio/wav',
      bytes: Buffer.from('synthetic-ic001b-audio-two-bytes-02', 'utf8'),
    },
    {
      storageKey: 'audio:three',
      path: 'projects/legacy/files/audio_three.wav',
      mimeType: 'audio/wav',
      bytes: Buffer.from('synthetic-ic001b-audio-three-bytes-03', 'utf8'),
    },
    {
      storageKey: 'audio:four',
      path: 'projects/legacy/files/audio_four.wav',
      mimeType: 'audio/wav',
      bytes: Buffer.from('synthetic-ic001b-audio-four-bytes-04', 'utf8'),
    },
  ]
}

export const canvasArchiveMedia = syntheticMedia()
export const canvasArchiveDigests: Readonly<Record<string, string>> = Object.fromEntries(
  canvasArchiveMedia.map((entry) => [entry.storageKey, sha256Hex(entry.bytes)]),
)
export const canvasArchiveBytesByKey: Readonly<Record<string, Buffer>> = Object.fromEntries(
  canvasArchiveMedia.map((entry) => [entry.storageKey, entry.bytes]),
)

function sizeOf(storageKey: string): number {
  return canvasArchiveMedia.find((entry) => entry.storageKey === storageKey)?.bytes.length ?? 0
}

function mediaNode(input: {
  id: string
  type: string
  title: string
  storageKey: string
  mimeType: string
  groupId?: string
}): Record<string, unknown> {
  return {
    id: input.id,
    type: input.type,
    title: input.title,
    position: { x: 10, y: 20 },
    width: 340,
    height: 160,
    metadata: {
      storageKey: input.storageKey,
      status: 'success',
      mimeType: input.mimeType,
      bytes: sizeOf(input.storageKey),
      ...(input.groupId === undefined ? {} : { groupId: input.groupId }),
    },
  }
}

function textNode(): Record<string, unknown> {
  return {
    id: 'text-1',
    type: 'text',
    title: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
    position: { x: 90.7, y: 168.2 },
    width: 340,
    height: 240,
    metadata: {
      content: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
      status: 'success',
      fontSize: 14,
      groupId: 'group-1',
    },
  }
}

function groupNode(): Record<string, unknown> {
  return {
    id: 'group-1',
    type: 'group',
    title: '组',
    position: { x: 66.7, y: 144.2 },
    width: 727.2,
    height: 319.7,
    metadata: { status: 'idle' },
  }
}

function archiveNodes(): Record<string, unknown>[] {
  return [
    mediaNode({
      id: 'video-1',
      type: 'video',
      title: 'cuts.mp4',
      storageKey: 'video:one',
      mimeType: 'video/mp4',
      groupId: 'group-1',
    }),
    mediaNode({
      id: 'audio-1',
      type: 'audio',
      title: 'cuts.mp4 音频.wav',
      storageKey: 'audio:two',
      mimeType: 'audio/wav',
    }),
    mediaNode({
      id: 'audio-2',
      type: 'audio',
      title: 'pace.wav',
      storageKey: 'audio:three',
      mimeType: 'audio/wav',
    }),
    mediaNode({
      id: 'audio-3',
      type: 'audio',
      title: 'pace.wav 截取.wav',
      storageKey: 'audio:four',
      mimeType: 'audio/wav',
    }),
    textNode(),
    groupNode(),
  ]
}

function archiveFiles(options: CanvasArchiveFixtureOptions): Record<string, unknown>[] {
  return canvasArchiveMedia.map((entry, index) => ({
    storageKey: entry.storageKey,
    path: entry.path,
    mimeType: entry.mimeType,
    bytes: entry.bytes.length,
    ...(options.corruptDigest === true && index === 0 ? { sha256: '0'.repeat(64) } : {}),
  }))
}

function archiveConnections(options: CanvasArchiveFixtureOptions): Record<string, unknown>[] {
  return [
    {
      id: 'conn-1',
      fromNodeId: 'video-1',
      toNodeId: options.invalidConnection === true ? 'missing-node' : 'audio-1',
    },
    { id: 'conn-2', fromNodeId: 'audio-2', toNodeId: 'audio-3', referenceOrder: 0 },
  ]
}

function archiveChatSessions(): Record<string, unknown>[] {
  return [
    {
      id: 'session-1',
      title: '分镜讨论',
      messages: [{ id: 'message-1', role: 'user', content: '保留原始剪辑顺序' }],
      agentState: {
        phase: 'script',
        approvedNodeIds: [],
        referenceNodeIds: [],
        pendingTaskIds: [],
        completedTaskIds: [],
      },
      protocolMessages: [],
      codexThreadId: 'thread-local',
      codexServiceId: 'service-local',
      createdAt: '2026-12-23T04:51:06.541Z',
      updatedAt: '2026-12-23T04:52:06.541Z',
    },
  ]
}

function archiveAgentConfig(): Record<string, unknown> {
  return {
    mode: 'api',
    textApiMode: 'chat',
    autoGenerateMedia: false,
    imageQuality: 'high',
    imageSize: '1024x1024',
    videoQuality: 'high',
    videoSize: '1280x720',
  }
}

function archiveProject(options: CanvasArchiveFixtureOptions): Record<string, unknown> {
  return {
    id: 'legacy-doc',
    title: '湖边走读 · 裁剪与分组',
    createdAt: '2026-12-23T04:51:06.541Z',
    updatedAt: '2026-12-23T04:55:05.536Z',
    nodes: archiveNodes(),
    connections: archiveConnections(options),
    chatSessions: archiveChatSessions(),
    activeChatId: 'session-1',
    agentConfig: archiveAgentConfig(),
    autoTitlePending: true,
    backgroundMode: 'lines',
    showImageInfo: false,
    viewport: { x: 0, y: 0, k: 1 },
    sidePanel: { open: false, width: 312 },
    agentPanel: { open: true, width: 420 },
  }
}

export function canvasArchiveManifest(options: CanvasArchiveFixtureOptions = {}): Record<string, unknown> {
  return {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: '2026-12-24T00:00:00.000Z',
    projects: [{ project: archiveProject(options), files: archiveFiles(options) }],
  }
}

export function canvasArchive(options: CanvasArchiveFixtureOptions = {}): Buffer {
  const omitted = new Set(options.omit ?? [])
  const entries: ZipEntrySpec[] = [
    { name: 'projects.json', data: JSON.stringify(canvasArchiveManifest(options)) },
    ...canvasArchiveMedia
      .filter((entry) => !omitted.has(entry.storageKey) && !omitted.has(entry.path))
      .map((entry) => ({ name: entry.path, data: entry.bytes })),
  ]
  return buildZip(entries)
}
