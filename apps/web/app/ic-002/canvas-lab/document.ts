import type { CanvasLabDocument, CanvasLabNode } from './model.ts'

function textNode(): CanvasLabNode {
  return {
    id: 'text-1',
    type: 'text',
    title: '开场旁白',
    position: { x: 40, y: 60 },
    width: 260,
    height: 120,
    ports: [{ id: 'out', direction: 'output', mediaType: 'text' }],
    metadata: { content: '第一行旁白\n第二行环境音描述', status: 'success', fontSize: 14 },
  }
}

function audioNode(): CanvasLabNode {
  return {
    id: 'audio-1',
    type: 'audio',
    title: '环境音',
    position: { x: 40, y: 220 },
    width: 260,
    height: 120,
    ports: [{ id: 'out', direction: 'output', mediaType: 'audio' }],
    metadata: { fileName: 'scene-audio.mp3', durationSeconds: 12, status: 'ready' },
  }
}

function imageNode(): CanvasLabNode {
  return {
    id: 'image-1',
    type: 'image',
    title: '场景图',
    position: { x: 420, y: 40 },
    width: 300,
    height: 160,
    ports: [{ id: 'out', direction: 'output', mediaType: 'image' }],
    metadata: { fileName: 'scene-frame.png', status: 'ready' },
  }
}

function videoNode(): CanvasLabNode {
  return {
    id: 'video-1',
    type: 'video',
    title: '场景视频',
    position: { x: 420, y: 420 },
    width: 300,
    height: 160,
    ports: [{ id: 'out', direction: 'output', mediaType: 'video' }],
    metadata: { fileName: 'scene-clip.mp4', status: 'ready' },
  }
}

function configNode(): CanvasLabNode {
  return {
    id: 'config-1',
    type: 'config',
    title: '生成配置',
    position: { x: 800, y: 220 },
    width: 240,
    height: 140,
    ports: [{ id: 'out', direction: 'output', mediaType: 'any' }],
    metadata: { model: 'video-lab', resolution: '720p' },
  }
}

export function initialCanvasLabDocument(): CanvasLabDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    showImageInfo: false,
    nodes: [textNode(), audioNode(), imageNode(), videoNode(), configNode()],
    edges: [],
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: false, width: 320 },
    agentPanel: { open: false, width: 360 },
  }
}
