import type {
  CanvasCameraControl,
  CanvasDocument,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasPanoramaView,
} from '../../src/canvas/index.ts'

export const panoramaMediaDigests: Readonly<Record<string, string>> = {
  'image:grid': 'a'.repeat(64),
  'image:still': 'b'.repeat(64),
}

export const panoramaCameraControl: CanvasCameraControl = {
  enabled: true,
  camera: 'panavision_dxl2',
  lens: 'arri_signature_prime',
  focalLength: 65,
  aperture: 5.6,
}

export const panoramaView: CanvasPanoramaView = {
  yaw: 30,
  pitch: -10,
  fov: 50,
}

function ports(): CanvasNode['ports'] {
  return [
    { id: 'in', direction: 'input', mediaType: 'image' },
    { id: 'out', direction: 'output', mediaType: 'image' },
  ]
}

function panoramaNode(): CanvasNode {
  return {
    id: 'panorama-1',
    type: 'panorama',
    title: 'grid.png',
    position: { x: 40, y: 40 },
    width: 340,
    height: 170,
    ports: ports(),
    metadata: {
      status: 'success',
      storageKey: 'image:grid',
      mimeType: 'image/png',
      bytes: 9381,
      naturalWidth: 1024,
      naturalHeight: 512,
      panoramaProjection: 'equirectangular',
      panoramaView: { yaw: 30, pitch: -10, fov: 50 },
      cameraControl: {
        enabled: true,
        camera: 'panavision_dxl2',
        lens: 'arri_signature_prime',
        focalLength: 65,
        aperture: 5.6,
      },
    },
  }
}

function imageNode(): CanvasNode {
  return {
    id: 'image-1',
    type: 'image',
    title: 'still.png',
    position: { x: 420, y: 40 },
    width: 340,
    height: 180,
    ports: ports(),
    metadata: {
      status: 'success',
      storageKey: 'image:still',
      mimeType: 'image/png',
      bytes: 1000,
      cameraControl: {
        enabled: false,
        camera: 'panavision_dxl2',
        lens: 'arri_signature_prime',
        focalLength: 50,
        aperture: 4,
      },
    },
  }
}

function mediaList(): CanvasMediaSummary[] {
  return [
    {
      storageKey: 'image:grid',
      path: 'projects/prj-004/files/grid.png',
      mimeType: 'image/png',
      bytes: 9381,
      sha256: panoramaMediaDigests['image:grid']!,
    },
    {
      storageKey: 'image:still',
      path: 'projects/prj-004/files/still.png',
      mimeType: 'image/png',
      bytes: 1000,
      sha256: panoramaMediaDigests['image:still']!,
    },
  ]
}

export function cameraPanoramaDocument(): CanvasDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: false,
    nodes: [panoramaNode(), imageNode()],
    edges: [],
    media: mediaList(),
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

export function rawCameraPanoramaDocument(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(cameraPanoramaDocument())) as Record<string, unknown>
}

export function nodeMetadata(doc: Record<string, unknown>, nodeId: string): CanvasJsonObject {
  const nodes = doc.nodes as { id: string; metadata: CanvasJsonObject }[]
  const node = nodes.find((entry) => entry.id === nodeId)
  if (!node) throw new Error(`缺少节点 ${nodeId}`)
  return node.metadata
}
