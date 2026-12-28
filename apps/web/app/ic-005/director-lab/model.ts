import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'

export type Vec3 = [number, number, number]

export const curves = ['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const
export type Curve = (typeof curves)[number]
export type Field = 'position' | 'rotation' | 'scale' | 'fov'
export type Key = { target: string; field: Field; frame: number; easing: Curve; value: number | Vec3 }
export type Timeline = { frames: number; keys: Key[] }

export type DirectorSchema = 'optisensus.director/1'
export type AssetKind = 'character' | 'model'
export type AssetSource = 'builtin' | 'fixture' | 'local'
export type AspectRatioValue = 'auto' | '1:1' | '2:1' | '3:4' | '4:3' | '16:9' | '21:9' | '9:16' | '1908:802'

export type DirectorAsset = {
  id: string
  kind: AssetKind
  name: string
  version: number
  source: AssetSource
  sourceRef?: string
  storageKey?: string
  mimeType?: string
  bytes?: number
  sha256?: string
  color?: string
}

export type DirectorObject = {
  locked?: boolean
  groupId?: string
  id: string
  assetId: string
  name: string
  visible: boolean
  transform: { position: Vec3; rotation: Vec3; scale: Vec3 }
  color?: string
}

export type DirectorCamera = {
  locked?: boolean
  groupId?: string
  markerHidden?: boolean
  targetObjectId?: string
  id: string
  name: string
  fov: number
  transform: { position: Vec3; rotation: Vec3 }
  aspectRatio: AspectRatioValue
}

export type DirectorPanorama = {
  archived?: true
  sourceNodeId: string
  sourceSha256: string
  name: string
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  bytes: number
  yaw: number
  radius: number
}

export type DirectorScene = {
  backgroundColor: string
  groundHeight: number
  showGrid: boolean
  panorama?: DirectorPanorama
}

export type DirectorProject = {
  timeline?: Timeline
  schema: DirectorSchema
  version: 1
  revision: number
  scene: DirectorScene
  assets: DirectorAsset[]
  objects: DirectorObject[]
  cameras: DirectorCamera[]
  selectedCameraIds?: string[]
  activeCameraId: string
}

export type AssetReference = {
  assetId: string
  referenceId: string
  versionLinkId: string
}

export type DirectorSourceAsset = {
  id: string
  kind: AssetKind
  name: string
  version: number
  source: AssetSource
  storageKey?: string
  sha256?: string
}

export type CaptureMetadata = {
  status: 'success'
  storageKey: string
  mimeType: 'image/png'
  bytes: number
  sha256: string
  naturalWidth: number
  naturalHeight: number
  derivedKind: 'director-capture'
  sourceNodeId: string
  sourceDirectorSchema: DirectorSchema
  sourceDirectorVersion: 1
  sourceDirectorRevision: number
  sourceFrame?: number
  captureId: string
  cameraId: string
  cameraName: string
  sourceCamera: DirectorCamera
  cameraIndex: number
  cameraAspectRatio: AspectRatioValue
  sourceAssets: DirectorSourceAsset[]
  sourceStorageKey?: string
  assetReference?: AssetReference | { assetId: string; referenceId: string; versionId: string }
  dataUrl: string
}

export type LabPort = {
  id: string
  direction: 'input' | 'output'
  mediaType: 'any' | 'text' | 'image' | 'audio' | 'video'
}

export type LabNode = CanvasNode

export type LabEdge = {
  id: string
  fromNodeId: string
  fromPortId: string
  toNodeId: string
  toPortId: string
}

export type LabMedia = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  sha256?: string
}

export type LabDocument = {
  directorId?: string
  nodes: LabNode[]
  edges: LabEdge[]
  media: LabMedia[]
}

export type AspectPreset = {
  value: AspectRatioValue
  label: string
  ratio: number | null
  width: number
  height: number
}

export const DIRECTOR_SCHEMA: DirectorSchema = 'optisensus.director/1'
export const DIRECTOR_NODE_ID = 'director-1'
export const DIRECTOR_TITLE = '三维导演台'
export const STORAGE_KEY = 'optisensus:ic-005:director-lab:v1'
export const STORAGE_VERSION = 1
export const MAX_STAGE_FILE_BYTES = 512 * 1024
export const ASSET_KINDS: readonly AssetKind[] = ['character', 'model']
export const ASSET_SOURCES: readonly AssetSource[] = ['builtin', 'fixture', 'local']
export const ASPECT_RATIOS: readonly AspectRatioValue[] = [
  'auto',
  '1:1',
  '2:1',
  '3:4',
  '4:3',
  '16:9',
  '21:9',
  '9:16',
  '1908:802',
]

export const ASPECT_PRESETS: readonly AspectPreset[] = [
  { value: 'auto', label: '自动', ratio: null, width: 1280, height: 720 },
  { value: '1:1', label: '1:1', ratio: 1, width: 1024, height: 1024 },
  { value: '2:1', label: '2:1', ratio: 2, width: 1440, height: 720 },
  { value: '3:4', label: '3:4', ratio: 3 / 4, width: 960, height: 1280 },
  { value: '4:3', label: '4:3', ratio: 4 / 3, width: 1280, height: 960 },
  { value: '16:9', label: '16:9', ratio: 16 / 9, width: 1280, height: 720 },
  { value: '21:9', label: '21:9', ratio: 21 / 9, width: 1680, height: 720 },
  { value: '9:16', label: '9:16', ratio: 9 / 16, width: 720, height: 1280 },
  { value: '1908:802', label: '1908×802', ratio: 1908 / 802, width: 1908, height: 802 },
]

export const OBJECT_PALETTE: readonly string[] = [
  '#5b9cf6',
  '#f07167',
  '#61d095',
  '#f4b860',
  '#b58cf4',
  '#49c6d1',
]

export const DIRECTOR_ASSET_REFERENCE: AssetReference = {
  assetId: 'ast_synth_director',
  referenceId: 'ref_synth_director',
  versionLinkId: 'alv_synth_director',
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
