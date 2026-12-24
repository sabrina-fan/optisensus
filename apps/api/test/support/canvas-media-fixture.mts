import type {
  CanvasAudioExtractInput,
  CanvasDocument,
  CanvasFrameCaptureInput,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
  CanvasTrimInput,
} from '../../src/canvas/index.ts'

export function digest(digit: string): string {
  return digit.repeat(64)
}

export function mediaEntry(
  storageKey: string,
  path: string,
  mimeType: string,
  bytes: number,
  digit?: string,
): CanvasMediaSummary {
  return {
    storageKey,
    path,
    mimeType,
    bytes,
    ...(digit === undefined ? {} : { sha256: digest(digit) }),
  }
}

export function nodePorts(mediaType: CanvasNodePort['mediaType']): CanvasNodePort[] {
  return [
    { id: 'in', direction: 'input', mediaType },
    { id: 'out', direction: 'output', mediaType },
  ]
}

export function mediaNode(
  id: string,
  type: CanvasNode['type'],
  title: string,
  storageKey: string,
  extra: CanvasJsonObject = {},
): CanvasNode {
  const mediaType: CanvasNodePort['mediaType'] =
    type === 'video' || type === 'audio' || type === 'image' || type === 'text' ? type : 'any'
  return {
    id,
    type,
    title,
    position: { x: 10, y: 20 },
    width: 340,
    height: 160,
    ports: nodePorts(mediaType),
    metadata: { storageKey, status: 'success', ...extra },
  }
}

export const videoAssetReference: CanvasJsonObject = {
  assetId: 'ast_video',
  referenceId: 'ref_video',
  versionLinkId: 'alv_video',
}

function videoAndDerivatives(): CanvasNode[] {
  const video = mediaNode('video-1', 'video', 'cuts.mp4', 'video:one', {
    mimeType: 'video/mp4',
    bytes: 136132,
    durationMs: 2000,
    naturalWidth: 320,
    naturalHeight: 180,
    assetReference: videoAssetReference,
  })
  const audio = mediaNode('audio-1', 'audio', 'cuts.mp4 音频.wav', 'audio:two', {
    mimeType: 'audio/wav',
    bytes: 64000,
    sourceNodeId: 'video-1',
    sourceStorageKey: 'video:one',
    assetReference: videoAssetReference,
  })
  const frame = mediaNode('frame-1', 'image', 'cuts.mp4 当前帧', 'image:frame', {
    mimeType: 'image/png',
    bytes: 2048,
    sourceNodeId: 'video-1',
    sourceStorageKey: 'video:one',
    assetReference: videoAssetReference,
  })
  return [video, audio, frame]
}

function stillAndSettings(): CanvasNode[] {
  const image = mediaNode('image-1', 'image', 'still.png', 'image:one', {
    mimeType: 'image/png',
    bytes: 4096,
  })
  const text: CanvasNode = {
    id: 'text-1',
    type: 'text',
    title: '旁白',
    position: { x: 400, y: 20 },
    width: 340,
    height: 240,
    ports: nodePorts('text'),
    metadata: { content: '合成旁白', status: 'success' },
  }
  const config: CanvasNode = {
    id: 'config-1',
    type: 'config',
    title: '输出配置',
    position: { x: 780, y: 20 },
    width: 300,
    height: 200,
    ports: nodePorts('any'),
    metadata: { model: 'synthetic-local', status: 'idle' },
  }
  return [image, text, config]
}

function fixtureEdges(): CanvasDocument['edges'] {
  return [
    {
      id: 'edge-video-audio',
      fromNodeId: 'video-1',
      fromPortId: 'out',
      toNodeId: 'audio-1',
      toPortId: 'in',
    },
    {
      id: 'edge-video-frame',
      fromNodeId: 'video-1',
      fromPortId: 'out',
      toNodeId: 'frame-1',
      toPortId: 'in',
    },
    {
      id: 'edge-text-image',
      fromNodeId: 'text-1',
      fromPortId: 'out',
      toNodeId: 'image-1',
      toPortId: 'in',
    },
  ]
}

function fixtureMedia(): CanvasDocument['media'] {
  return [
    mediaEntry('video:one', 'projects/prj/files/video_one.mp4', 'video/mp4', 136132, '1'),
    mediaEntry('audio:two', 'projects/prj/files/audio_two.wav', 'audio/wav', 64000, '2'),
    mediaEntry('image:frame', 'projects/prj/files/image_frame.png', 'image/png', 2048, '3'),
    mediaEntry('image:one', 'projects/prj/files/image_one.png', 'image/png', 4096, '4'),
  ]
}

export function mediaDocument(): CanvasDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: true,
    nodes: [...videoAndDerivatives(), ...stillAndSettings()],
    edges: fixtureEdges(),
    media: fixtureMedia(),
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

export function rawMediaDocument(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(mediaDocument())) as Record<string, unknown>
}

export function audioInput(overrides: Partial<CanvasAudioExtractInput> = {}): CanvasAudioExtractInput {
  return {
    sourceNodeId: 'video-1',
    nodeId: 'audio-ok',
    edgeId: 'edge-audio-ok',
    title: '合成音轨',
    media: mediaEntry('audio:ok', 'projects/prj/files/ok.wav', 'audio/wav', 1),
    ...overrides,
  }
}

export function trimInput(overrides: Partial<CanvasTrimInput> = {}): CanvasTrimInput {
  return {
    kind: 'audio',
    sourceNodeId: 'audio-1',
    nodeId: 'trim-ok',
    edgeId: 'edge-trim-ok',
    title: '合成裁剪',
    media: mediaEntry('audio:trim', 'projects/prj/files/trim.wav', 'audio/wav', 1),
    trim: { start: 0.5, end: 1.5 },
    duration: 2,
    ...overrides,
  }
}

export function frameInput(overrides: Partial<CanvasFrameCaptureInput> = {}): CanvasFrameCaptureInput {
  return {
    sourceNodeId: 'video-1',
    nodeId: 'frame-ok',
    edgeId: 'edge-frame-ok',
    title: '合成帧',
    media: mediaEntry('image:frame-ok', 'projects/prj/files/frame_ok.png', 'image/png', 1),
    frame: 'first',
    duration: 2,
    fps: 30,
    ...overrides,
  }
}
