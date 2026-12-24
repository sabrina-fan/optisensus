import type {
  CanvasDocument,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
} from '../../src/canvas/index.ts'

export const canvasMediaDigests: Readonly<Record<string, string>> = {
  'video:one': '1'.repeat(64),
  'audio:two': '2'.repeat(64),
  'audio:three': '3'.repeat(64),
  'audio:four': '4'.repeat(64),
}

function ports(mediaType: CanvasNodePort['mediaType']): CanvasNodePort[] {
  return [
    { id: 'in', direction: 'input', mediaType },
    { id: 'out', direction: 'output', mediaType },
  ]
}

function mediaNode(
  id: string,
  type: CanvasNode['type'],
  title: string,
  storageKey: string,
  extra: CanvasJsonObject = {},
): CanvasNode {
  const mediaType = type === 'video' || type === 'audio' ? type : 'any'
  return {
    id,
    type,
    title,
    position: { x: 10, y: 20 },
    width: 340,
    height: 160,
    ports: ports(mediaType),
    metadata: { storageKey, status: 'success', ...extra },
  }
}

function fixtureNodes(): CanvasNode[] {
  return [
    mediaNode('video-1', 'video', 'cuts.mp4', 'video:one', {
      mimeType: 'video/mp4',
      bytes: 136132,
      groupId: 'group-1',
    }),
    mediaNode('audio-1', 'audio', 'cuts.mp4 音频.wav', 'audio:two', {
      mimeType: 'audio/wav',
      bytes: 96300,
    }),
    mediaNode('audio-2', 'audio', 'pace.wav', 'audio:three', {
      mimeType: 'audio/wav',
      bytes: 383380,
    }),
    mediaNode('audio-3', 'audio', 'pace.wav 截取.wav', 'audio:four', {
      mimeType: 'audio/wav',
      bytes: 128398,
    }),
    {
      id: 'text-1',
      type: 'text',
      title: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
      position: { x: 90.7, y: 168.2 },
      width: 340,
      height: 240,
      ports: ports('text'),
      metadata: {
        content: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
        status: 'success',
        fontSize: 14,
        groupId: 'group-1',
      },
    },
    {
      id: 'group-1',
      type: 'group',
      title: '组',
      position: { x: 66.7, y: 144.2 },
      width: 727.2,
      height: 319.7,
      ports: [],
      metadata: { status: 'idle' },
    },
  ]
}

function fixtureMedia(): CanvasMediaSummary[] {
  return [
    {
      storageKey: 'video:one',
      path: 'projects/prj-doc/files/video_one.mp4',
      mimeType: 'video/mp4',
      bytes: 136132,
      sha256: canvasMediaDigests['video:one']!,
    },
    {
      storageKey: 'audio:two',
      path: 'projects/prj-doc/files/audio_two.wav',
      mimeType: 'audio/wav',
      bytes: 96300,
      sha256: canvasMediaDigests['audio:two']!,
    },
    {
      storageKey: 'audio:three',
      path: 'projects/prj-doc/files/audio_three.wav',
      mimeType: 'audio/wav',
      bytes: 383380,
      sha256: canvasMediaDigests['audio:three']!,
    },
    {
      storageKey: 'audio:four',
      path: 'projects/prj-doc/files/audio_four.wav',
      mimeType: 'audio/wav',
      bytes: 128398,
      sha256: canvasMediaDigests['audio:four']!,
    },
  ]
}

export function canvasFixtureDocument(): CanvasDocument {
  return {
    viewport: { x: 12.5, y: -30, k: 1.25 },
    backgroundMode: 'dots',
    showImageInfo: true,
    nodes: fixtureNodes(),
    edges: [
      {
        id: 'edge-video-audio',
        fromNodeId: 'video-1',
        fromPortId: 'out',
        toNodeId: 'audio-1',
        toPortId: 'in',
      },
      {
        id: 'edge-pace-trim',
        fromNodeId: 'audio-2',
        fromPortId: 'out',
        toNodeId: 'audio-3',
        toPortId: 'in',
        referenceOrder: 0,
      },
    ],
    media: fixtureMedia(),
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: true,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

function legacyNode(
  id: string,
  type: string,
  title: string,
  metadata: Record<string, unknown>,
): Record<string, unknown> {
  return { id, type, title, position: { x: 10, y: 20 }, width: 340, height: 160, metadata }
}

function legacyNodes(): Record<string, unknown>[] {
  return [
    legacyNode('video-1', 'video', 'cuts.mp4', {
      storageKey: 'video:one',
      status: 'success',
      mimeType: 'video/mp4',
      bytes: 136132,
      groupId: 'group-1',
    }),
    legacyNode('audio-1', 'audio', 'cuts.mp4 音频.wav', {
      storageKey: 'audio:two',
      status: 'success',
      mimeType: 'audio/wav',
      bytes: 96300,
    }),
    legacyNode('audio-2', 'audio', 'pace.wav', {
      storageKey: 'audio:three',
      status: 'success',
      mimeType: 'audio/wav',
      bytes: 383380,
    }),
    legacyNode('audio-3', 'audio', 'pace.wav 截取.wav', {
      storageKey: 'audio:four',
      status: 'success',
      mimeType: 'audio/wav',
      bytes: 128398,
    }),
    legacyNode('text-1', 'text', '湖边走读剪贴板\n第一行看落日，第二行看水面。', {
      content: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
      status: 'success',
      fontSize: 14,
      groupId: 'group-1',
    }),
    legacyNode('group-1', 'group', '组', { status: 'idle' }),
  ]
}

function legacyFiles(): Record<string, unknown>[] {
  return [
    {
      storageKey: 'video:one',
      path: 'projects/legacy/files/video_one.mp4',
      mimeType: 'video/mp4',
      bytes: 136132,
    },
    {
      storageKey: 'audio:two',
      path: 'projects/legacy/files/audio_two.wav',
      mimeType: 'audio/wav',
      bytes: 96300,
    },
    {
      storageKey: 'audio:three',
      path: 'projects/legacy/files/audio_three.wav',
      mimeType: 'audio/wav',
      bytes: 383380,
    },
    {
      storageKey: 'audio:four',
      path: 'projects/legacy/files/audio_four.wav',
      mimeType: 'audio/wav',
      bytes: 128398,
    },
  ]
}

export function canvasLegacyPackage(): Record<string, unknown> {
  return {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: '2026-12-24T00:00:00.000Z',
    projects: [
      {
        project: {
          id: 'legacy-doc',
          title: '湖边走读 · 裁剪与分组',
          createdAt: '2026-12-23T04:51:06.541Z',
          updatedAt: '2026-12-23T04:55:05.536Z',
          nodes: legacyNodes(),
          connections: [
            { id: 'conn-1', fromNodeId: 'video-1', toNodeId: 'audio-1' },
            { id: 'conn-2', fromNodeId: 'audio-2', toNodeId: 'audio-3', referenceOrder: 0 },
          ],
          chatSessions: [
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
          ],
          activeChatId: 'session-1',
          agentConfig: {
            mode: 'api',
            textApiMode: 'chat',
            autoGenerateMedia: false,
            imageQuality: 'high',
            imageSize: '1024x1024',
            videoQuality: 'high',
            videoSize: '1280x720',
          },
          autoTitlePending: true,
          backgroundMode: 'lines',
          showImageInfo: false,
          viewport: { x: 0, y: 0, k: 1 },
          sidePanel: { open: false, width: 312 },
          agentPanel: { open: true, width: 420 },
        },
        files: legacyFiles(),
      },
    ],
  }
}
