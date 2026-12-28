import { parseTimeline } from './director-timeline.ts'
import type { CanvasMediaSummary, CanvasNode } from './types.ts'
import {
  assertKeys,
  booleanValue,
  failDocument,
  finiteNumber,
  identifierValue,
  integerAtLeast,
  mimeTypeValue,
  nameValue,
  plainRecord,
  sha256Value,
  storageKeyValue,
  stringValue,
} from './validate.ts'

type CanvasDirectorSchema = 'optisensus.director/1'
type CanvasDirectorAssetKind = 'character' | 'model'
type CanvasDirectorAssetSource = 'builtin' | 'fixture' | 'local'
type CanvasDirectorAspectRatio =
  | 'auto'
  | '1:1'
  | '2:1'
  | '3:4'
  | '4:3'
  | '16:9'
  | '21:9'
  | '9:16'
  | '1908:802'
type CanvasDirectorVec3 = [number, number, number]

type CanvasDirectorAsset = {
  id: string
  kind: CanvasDirectorAssetKind
  name: string
  version: number
  source: CanvasDirectorAssetSource
  sourceRef?: string
  storageKey?: string
  mimeType?: string
  bytes?: number
  sha256?: string
  color?: string
}

type CanvasDirectorTransform = {
  position: CanvasDirectorVec3
  rotation: CanvasDirectorVec3
  scale: CanvasDirectorVec3
}

type CanvasDirectorObject = {
  locked?: boolean
  groupId?: string
  id: string
  assetId: string
  name: string
  visible: boolean
  transform: CanvasDirectorTransform
  color?: string
}

type CanvasDirectorCamera = {
  locked?: boolean
  groupId?: string
  markerHidden?: boolean
  targetObjectId?: string
  id: string
  name: string
  fov: number
  transform: { position: CanvasDirectorVec3; rotation: CanvasDirectorVec3 }
  aspectRatio: CanvasDirectorAspectRatio
}

type CanvasDirectorPanorama = {
  archived?: true
  sourceNodeId: string
  sourceSha256: string
  name: string
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  bytes: number
  yaw: number
  radius: number
}

type CanvasDirectorScene = {
  backgroundColor: string
  groundHeight: number
  showGrid: boolean
  panorama?: CanvasDirectorPanorama
}

export type CanvasDirectorProject = {
  schema: CanvasDirectorSchema
  version: 1
  revision: number
  scene: CanvasDirectorScene
  assets: CanvasDirectorAsset[]
  objects: CanvasDirectorObject[]
  cameras: CanvasDirectorCamera[]
  timeline?: ReturnType<typeof parseTimeline>
  selectedCameraIds?: string[]
  activeCameraId: string
}

const assetKinds: readonly CanvasDirectorAssetKind[] = ['character', 'model']
const assetSources: readonly CanvasDirectorAssetSource[] = ['builtin', 'fixture', 'local']
const aspectRatios: readonly CanvasDirectorAspectRatio[] = [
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
const colorPattern = /^#[0-9a-fA-F]{6}$/u
const MAX_ASSETS = 128
const MAX_OBJECTS = 128
const MAX_CAMERAS = 32

function enumValue<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T
  return failDocument(`${label}不受支持`)
}

function colorValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || !colorPattern.test(value)) {
    return failDocument(`${label}必须是 6 位十六进制颜色`)
  }
  return value
}

function vec3Value(value: unknown, label: string): CanvasDirectorVec3 {
  if (!Array.isArray(value) || value.length !== 3) return failDocument(`${label}必须是三维向量`)
  return [
    finiteNumber(value[0], `${label} X`, failDocument),
    finiteNumber(value[1], `${label} Y`, failDocument),
    finiteNumber(value[2], `${label} Z`, failDocument),
  ]
}

function boundedArray(value: unknown, label: string, max: number): unknown[] {
  if (!Array.isArray(value)) return failDocument(`${label}必须是数组`)
  if (value.length > max) failDocument(`${label}数量超出上限 ${max}`)
  return value
}

function parseAsset(value: unknown): CanvasDirectorAsset {
  const record = plainRecord(value, '导演台素材', failDocument)
  assertKeys(
    record,
    ['id', 'kind', 'name', 'version', 'source'],
    ['sourceRef', 'storageKey', 'mimeType', 'bytes', 'sha256', 'color'],
    '导演台素材',
    failDocument,
  )
  const asset: CanvasDirectorAsset = {
    id: identifierValue(record.id, '导演台素材 ID', failDocument),
    kind: enumValue(record.kind, assetKinds, '导演台素材类型'),
    name: nameValue(record.name, '导演台素材名称', failDocument),
    version: integerAtLeast(record.version, '导演台素材版本', failDocument, 1),
    source: enumValue(record.source, assetSources, '导演台素材来源'),
  }
  if (record.sourceRef !== undefined)
    asset.sourceRef = stringValue(record.sourceRef, '素材来源标识', failDocument)
  if (record.storageKey !== undefined) {
    asset.storageKey = storageKeyValue(record.storageKey, '素材存储键', failDocument)
  }
  if (record.mimeType !== undefined)
    asset.mimeType = mimeTypeValue(record.mimeType, '素材 MIME', failDocument)
  if (record.bytes !== undefined) asset.bytes = integerAtLeast(record.bytes, '素材字节数', failDocument, 0)
  if (record.sha256 !== undefined) asset.sha256 = sha256Value(record.sha256, '素材摘要', failDocument)
  if (record.color !== undefined) asset.color = colorValue(record.color, '素材颜色')
  return asset
}

function parseTransform(value: unknown): CanvasDirectorTransform {
  const record = plainRecord(value, '舞台对象变换', failDocument)
  assertKeys(record, ['position', 'rotation', 'scale'], [], '舞台对象变换', failDocument)
  return {
    position: vec3Value(record.position, '对象位置'),
    rotation: vec3Value(record.rotation, '对象旋转'),
    scale: vec3Value(record.scale, '对象缩放'),
  }
}

function itemFlags(record: Record<string, unknown>) {
  return {
    ...(record.locked === undefined ? {} : { locked: booleanValue(record.locked, '对象锁定', failDocument) }),
    ...(record.groupId === undefined
      ? {}
      : { groupId: identifierValue(record.groupId, '分组 ID', failDocument) }),
  }
}

function parseObject(value: unknown): CanvasDirectorObject {
  const record = plainRecord(value, '导演台对象', failDocument)
  assertKeys(
    record,
    ['id', 'assetId', 'name', 'visible', 'transform'],
    ['color', 'locked', 'groupId'],
    '导演台对象',
    failDocument,
  )
  const object: CanvasDirectorObject = {
    ...itemFlags(record),
    id: identifierValue(record.id, '导演台对象 ID', failDocument),
    assetId: identifierValue(record.assetId, '对象素材 ID', failDocument),
    name: nameValue(record.name, '导演台对象名称', failDocument),
    visible: booleanValue(record.visible, '对象可见性', failDocument),
    transform: parseTransform(record.transform),
  }
  if (record.color !== undefined) object.color = colorValue(record.color, '对象颜色')
  return object
}

function parseCameraTransform(value: unknown): CanvasDirectorCamera['transform'] {
  const record = plainRecord(value, '机位变换', failDocument)
  assertKeys(record, ['position', 'rotation'], [], '机位变换', failDocument)
  return {
    position: vec3Value(record.position, '机位位置'),
    rotation: vec3Value(record.rotation, '机位旋转'),
  }
}

function fovValue(value: unknown): number {
  const fov = finiteNumber(value, '机位视野', failDocument)
  if (fov < 10 || fov > 120) failDocument('机位视野必须在 10 到 120 度之间')
  return fov
}

function parseCamera(value: unknown): CanvasDirectorCamera {
  const record = plainRecord(value, '导演台机位', failDocument)
  assertKeys(
    record,
    ['id', 'name', 'fov', 'transform', 'aspectRatio'],
    ['targetObjectId', 'locked', 'groupId', 'markerHidden'],
    '导演台机位',
    failDocument,
  )
  return {
    id: identifierValue(record.id, '机位 ID', failDocument),
    name: nameValue(record.name, '机位名称', failDocument),
    ...itemFlags(record),
    ...(record.markerHidden === undefined
      ? {}
      : { markerHidden: booleanValue(record.markerHidden, '机位标记', failDocument) }),
    fov: fovValue(record.fov),
    transform: parseCameraTransform(record.transform),
    ...(record.targetObjectId === undefined
      ? {}
      : { targetObjectId: identifierValue(record.targetObjectId, '注视对象 ID', failDocument) }),
    aspectRatio: enumValue(record.aspectRatio, aspectRatios, '机位画幅'),
  }
}

function panoramaLength(record: Record<string, unknown>) {
  const bytes = integerAtLeast(record.bytes, '全景图大小', failDocument, 1)
  if (record.archived !== undefined && record.archived !== true) failDocument('全景图来源无效')
  if (bytes > (record.archived ? 32 * 1024 * 1024 : 512 * 1024)) failDocument('全景图大小超出限制')
  return bytes
}
function parsePanorama(value: unknown): CanvasDirectorPanorama {
  const record = plainRecord(value, '全景背景', failDocument)
  assertKeys(
    record,
    ['sourceNodeId', 'sourceSha256', 'name', 'mimeType', 'bytes', 'yaw', 'radius'],
    ['archived'],
    '全景背景',
    failDocument,
  )
  const mimeType = stringValue(record.mimeType, '全景图格式', failDocument)
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) failDocument('全景图格式无效')
  const yaw = finiteNumber(record.yaw, '全景图水平旋转', failDocument)
  if (yaw < -180 || yaw > 180) failDocument('全景图水平旋转必须在 -180 到 180 之间')
  const radius = finiteNumber(record.radius, '全景球半径', failDocument)
  if (radius < 10 || radius > 300) failDocument('全景球半径必须在 10 到 300 之间')
  const bytes = panoramaLength(record)
  return {
    ...(record.archived ? { archived: true as const } : {}),
    sourceNodeId: identifierValue(record.sourceNodeId, '全景图节点', failDocument),
    sourceSha256: sha256Value(record.sourceSha256, '全景图摘要', failDocument),
    name: nameValue(record.name, '全景图名称', failDocument),
    mimeType: mimeType as CanvasDirectorPanorama['mimeType'],
    bytes,
    yaw,
    radius,
  }
}

function parseScene(value: unknown): CanvasDirectorScene {
  const record = plainRecord(value, '导演台场景', failDocument)
  assertKeys(
    record,
    ['backgroundColor', 'groundHeight', 'showGrid'],
    ['panorama'],
    '导演台场景',
    failDocument,
  )
  return {
    backgroundColor: colorValue(record.backgroundColor, '场景背景色'),
    groundHeight: finiteNumber(record.groundHeight, '场景地面高度', failDocument),
    showGrid: booleanValue(record.showGrid, '场景网格开关', failDocument),
    ...(record.panorama === undefined ? {} : { panorama: parsePanorama(record.panorama) }),
  }
}

function uniqueIds<T extends { id: string }>(items: readonly T[], label: string): Set<string> {
  const ids = new Set<string>()
  for (const item of items) {
    if (ids.has(item.id)) failDocument(`${label} ID 重复：${item.id}`)
    ids.add(item.id)
  }
  return ids
}

function validateReferences(
  project: Pick<CanvasDirectorProject, 'assets' | 'objects' | 'cameras' | 'activeCameraId'>,
): void {
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  const keys = new Set<string>()
  for (const asset of project.assets) {
    if (asset.storageKey === undefined) continue
    if (keys.has(asset.storageKey)) failDocument(`导演台素材存储键重复：${asset.storageKey}`)
    keys.add(asset.storageKey)
  }
  for (const object of project.objects) {
    if (!assets.has(object.assetId)) failDocument(`导演台对象引用了不存在的素材：${object.assetId}`)
  }
  for (const { targetObjectId } of project.cameras) {
    if (targetObjectId !== undefined && !project.objects.some((object) => object.id === targetObjectId))
      failDocument('机位注视对象不存在')
  }
  if (!project.cameras.some((camera) => camera.id === project.activeCameraId)) {
    failDocument(`当前机位不存在：${project.activeCameraId}`)
  }
}

export function parseCanvasDirectorProject(value: unknown): CanvasDirectorProject {
  const record = plainRecord(value, '导演台工程', failDocument)
  assertKeys(
    record,
    ['schema', 'version', 'revision', 'scene', 'assets', 'objects', 'cameras', 'activeCameraId'],
    ['selectedCameraIds', 'timeline'],
    '导演台工程',
    failDocument,
  )
  if (record.schema !== 'optisensus.director/1') failDocument('导演台工程 schema 不受支持')
  if (record.version !== 1) failDocument('导演台工程版本不受支持')
  const assets = boundedArray(record.assets, '导演台素材', MAX_ASSETS).map(parseAsset)
  const objects = boundedArray(record.objects, '导演台对象', MAX_OBJECTS).map(parseObject)
  const cameras = boundedArray(record.cameras, '导演台机位', MAX_CAMERAS).map(parseCamera)
  if (cameras.length === 0) failDocument('导演台至少需要一个机位')
  const project: CanvasDirectorProject = {
    schema: 'optisensus.director/1',
    version: 1,
    revision: integerAtLeast(record.revision, '导演台工程修订号', failDocument, 1),
    scene: parseScene(record.scene),
    assets,
    objects,
    cameras,
    activeCameraId: identifierValue(record.activeCameraId, '当前机位 ID', failDocument),
  }
  uniqueIds(assets, '导演台素材')
  uniqueIds(objects, '导演台对象')
  uniqueIds(cameras, '导演台机位')
  if (record.selectedCameraIds !== undefined) {
    const ids = boundedArray(record.selectedCameraIds, '已选机位', MAX_CAMERAS).map((id) =>
      identifierValue(id, '机位 ID', failDocument),
    )
    if (new Set(ids).size !== ids.length || ids.some((id) => !cameras.some((c) => c.id === id)))
      failDocument('已选机位无效')
    project.selectedCameraIds = ids
  }
  if (record.timeline !== undefined) project.timeline = parseTimeline(record.timeline, objects, cameras)
  validateReferences(project)
  return project
}

export function validateDirectorNode(
  node: CanvasNode,
  mediaByKey: ReadonlyMap<string, CanvasMediaSummary>,
): void {
  const value = node.metadata.directorProject
  if (value === undefined) return
  if (node.type !== 'director') failDocument(`非导演台节点不能保存导演台工程：${node.id}`)
  const project = parseCanvasDirectorProject(value)
  for (const asset of project.assets) {
    if (asset.storageKey !== undefined && !mediaByKey.has(asset.storageKey)) {
      failDocument(`导演台引用了不存在的媒体：${asset.storageKey}`)
    }
  }
}
