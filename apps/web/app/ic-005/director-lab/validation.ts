import { validateMotion } from './motion-validation.ts'
import { syncCameraTargets } from './camera-target.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import {
  ASPECT_RATIOS,
  ASSET_KINDS,
  ASSET_SOURCES,
  DIRECTOR_NODE_ID,
  DIRECTOR_SCHEMA,
  cloneJson,
} from './model.ts'

const NODE_TYPES = ['director', 'image', 'panorama', 'text', 'audio', 'video', 'config', 'group'] as const
const PORT_DIRECTIONS = ['input', 'output'] as const
const PORT_TYPES = ['any', 'text', 'image', 'audio', 'video'] as const
const PNG_PREFIX = 'data:image/png;base64,'
const SHA_PATTERN = /^[0-9a-f]{64}$/u
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/u

type Rec = Record<string, unknown>

function fail(label: string): never {
  throw new Error(`保存的数据无效：${label}`)
}

function asRecord(value: unknown, label: string): Rec {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${label}必须是对象`)
  return value as Rec
}

function list(value: unknown, label: string, max: number): unknown[] {
  if (!Array.isArray(value)) fail(`${label}必须是数组`)
  if (value.length > max) fail(`${label}数量超出上限`)
  return value
}

function str(value: unknown, label: string, max = 512): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    fail(`${label}必须是非空字符串`)
  }
  return value
}

function fin(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label}必须是有限数字`)
  return value
}

function int(value: unknown, label: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(`${label}必须是整数且不小于 ${min}`)
  }
  return value
}

function bool(value: unknown, label: string): void {
  if (typeof value !== 'boolean') fail(`${label}必须是布尔值`)
}

function vec3(value: unknown, label: string): void {
  if (!Array.isArray(value) || value.length !== 3) fail(`${label}必须是三维向量`)
  for (const item of value) fin(item, label)
}

function hexColor(value: unknown, label: string): void {
  if (typeof value !== 'string' || !COLOR_PATTERN.test(value)) fail(`${label}必须是十六进制颜色`)
}

function oneOf(value: unknown, allowed: readonly string[], label: string): void {
  if (typeof value !== 'string' || !allowed.includes(value)) fail(`${label}不受支持`)
}

function sha256(value: unknown, label: string): void {
  if (typeof value !== 'string' || !SHA_PATTERN.test(value)) fail(`${label}必须是 64 位摘要`)
}

function validateTransform(value: unknown, withScale: boolean): void {
  const rec = asRecord(value, '变换')
  vec3(rec.position, '位置')
  vec3(rec.rotation, '旋转')
  if (withScale) vec3(rec.scale, '缩放')
}

function validateAsset(value: unknown, ids: Set<string>, keys: Set<string>): void {
  const rec = asRecord(value, '导演台素材')
  const id = str(rec.id, '素材 ID')
  if (ids.has(id)) fail(`素材 ID 重复：${id}`)
  ids.add(id)
  oneOf(rec.kind, ASSET_KINDS, '素材类型')
  str(rec.name, '素材名称', 200)
  int(rec.version, '素材版本', 1)
  oneOf(rec.source, ASSET_SOURCES, '素材来源')
  if (rec.sourceRef !== undefined) str(rec.sourceRef, '素材来源标识')
  if (rec.storageKey !== undefined) {
    const key = str(rec.storageKey, '素材存储键')
    if (keys.has(key)) fail(`素材存储键重复：${key}`)
    keys.add(key)
  }
  if (rec.mimeType !== undefined) str(rec.mimeType, '素材 MIME', 128)
  if (rec.bytes !== undefined) int(rec.bytes, '素材字节数', 0)
  if (rec.sha256 !== undefined) sha256(rec.sha256, '素材摘要')
  if (rec.color !== undefined) hexColor(rec.color, '素材颜色')
}

function validateAssets(value: unknown): { assetIds: Set<string>; storageKeys: Set<string> } {
  const items = list(value, '导演台素材列表', 128)
  const assetIds = new Set<string>()
  const storageKeys = new Set<string>()
  for (const item of items) validateAsset(item, assetIds, storageKeys)
  return { assetIds, storageKeys }
}

function validateFlags(rec: Rec) {
  if (rec.locked !== undefined) bool(rec.locked, '锁定')
  if (rec.groupId !== undefined && !/^[A-Za-z0-9._:-]{1,128}$/u.test(str(rec.groupId, '组 ID')))
    fail('组 ID 无效')
}

function validateObject(value: unknown, assetIds: ReadonlySet<string>, ids: Set<string>): void {
  const rec = asRecord(value, '导演台对象')
  const id = str(rec.id, '对象 ID')
  if (ids.has(id)) fail(`对象 ID 重复：${id}`)
  ids.add(id)
  const assetId = str(rec.assetId, '对象素材 ID')
  if (!assetIds.has(assetId)) fail(`对象引用了不存在的素材：${assetId}`)
  str(rec.name, '对象名称', 200)
  validateFlags(rec)
  bool(rec.visible, '对象可见性')
  validateTransform(rec.transform, true)
  if (rec.color !== undefined) hexColor(rec.color, '对象颜色')
}

function validateObjects(value: unknown, assetIds: ReadonlySet<string>): Set<string> {
  const items = list(value, '导演台对象列表', 128)
  const ids = new Set<string>()
  for (const item of items) validateObject(item, assetIds, ids)
  return ids
}

function validateCamera(value: unknown, ids: Set<string>, objectIds: ReadonlySet<string>): void {
  const rec = asRecord(value, '导演台机位')
  const id = str(rec.id, '机位 ID')
  if (ids.has(id)) fail(`机位 ID 重复：${id}`)
  ids.add(id)
  str(rec.name, '机位名称', 200)
  validateFlags(rec)
  if (rec.markerHidden !== undefined) bool(rec.markerHidden, '隐藏机位标记')
  const fov = fin(rec.fov, '机位视野')
  if (fov < 10 || fov > 120) fail('机位视野必须在 10 到 120 度之间')
  validateTransform(rec.transform, false)
  oneOf(rec.aspectRatio, ASPECT_RATIOS, '机位画幅')
  if (rec.targetObjectId !== undefined) {
    const target = str(rec.targetObjectId, '机位注视对象 ID')
    if (!objectIds.has(target)) fail('机位注视目标不存在')
  }
}

function validateCameras(value: unknown, objectIds: ReadonlySet<string>): Set<string> {
  const items = list(value, '导演台机位列表', 32)
  if (items.length === 0) fail('导演台至少需要一个机位')
  const ids = new Set<string>()
  for (const item of items) validateCamera(item, ids, objectIds)
  return ids
}

function validateScene(value: unknown): void {
  const rec = asRecord(value, '导演台场景')
  hexColor(rec.backgroundColor, '场景背景色')
  fin(rec.groundHeight, '场景地面高度')
  bool(rec.showGrid, '场景网格开关')
  if (rec.panorama === undefined) return
  const pano = asRecord(rec.panorama, '全景背景')
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(str(pano.sourceNodeId, '全景图节点', 128))) fail('全景图节点无效')
  const sha = str(pano.sourceSha256, '全景图摘要', 64)
  if (!SHA_PATTERN.test(sha)) fail('全景图摘要无效')
  if (!str(pano.name, '全景图名称', 200).trim()) fail('全景图名称无效')
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(pano.mimeType as string)) fail('全景图格式无效')
  if (pano.archived !== undefined && pano.archived !== true) fail('全景图来源无效')
  int(pano.bytes, '全景图大小', 1, pano.archived ? 32 * 1024 * 1024 : 512 * 1024)
  validatePanoramaView(pano)
}
function validatePanoramaView(pano: Rec) {
  const yaw = fin(pano.yaw, '全景图水平旋转')
  if (yaw < -180 || yaw > 180) fail('全景图水平旋转必须在 -180 到 180 之间')
  const radius = fin(pano.radius, '全景球半径')
  if (radius < 10 || radius > 300) fail('全景球半径必须在 10 到 300 之间')
}

export function parseDirectorProject(value: unknown): DirectorProject {
  const rec = asRecord(value, '导演台工程')
  if (rec.schema !== DIRECTOR_SCHEMA) fail('导演台 schema 不受支持')
  if (rec.version !== 1) fail('导演台版本不受支持')
  int(rec.revision, '导演台修订号', 1)
  validateScene(rec.scene)
  const { assetIds } = validateAssets(rec.assets)
  const objectIds = validateObjects(rec.objects, assetIds)
  const cameraIds = validateCameras(rec.cameras, objectIds)
  if (rec.selectedCameraIds !== undefined) {
    const ids = list(rec.selectedCameraIds, '已选机位', 32)
    if (new Set(ids).size !== ids.length || ids.some((id) => !cameraIds.has(str(id, '机位 ID'))))
      fail('已选机位无效')
  }
  const activeCameraId = str(rec.activeCameraId, '当前机位 ID')
  if (!cameraIds.has(activeCameraId)) fail(`当前机位不存在：${activeCameraId}`)
  const project = cloneJson(value) as DirectorProject
  if (rec.timeline !== undefined) validateMotion(rec.timeline, objectIds, cameraIds)
  syncCameraTargets(project)
  return project
}

function validateSourceAssets(value: unknown, mediaKeys: ReadonlySet<string>): void {
  const items = list(value, '来源素材快照', 128)
  for (const item of items) {
    const rec = asRecord(item, '来源素材快照项')
    str(rec.id, '来源素材 ID')
    oneOf(rec.kind, ASSET_KINDS, '来源素材类型')
    str(rec.name, '来源素材名称', 200)
    int(rec.version, '来源素材版本', 1)
    oneOf(rec.source, ASSET_SOURCES, '来源素材来源')
    if (rec.storageKey !== undefined) {
      const key = str(rec.storageKey, '来源素材存储键')
      if (!mediaKeys.has(key)) fail(`来源素材媒体不存在：${key}`)
    }
    if (rec.sha256 !== undefined) sha256(rec.sha256, '来源素材摘要')
  }
}

function validateCaptureDelivery(meta: Rec, mediaKeys: ReadonlySet<string>): void {
  const storageKey = str(meta.storageKey, '截图存储键')
  if (!mediaKeys.has(storageKey)) fail(`截图媒体不存在：${storageKey}`)
  if (meta.mimeType !== 'image/png') fail('截图 MIME 必须是 image/png')
  int(meta.bytes, '截图字节数', 1)
  sha256(meta.sha256, '截图摘要')
  int(meta.naturalWidth, '截图宽度', 1, 8192)
  int(meta.naturalHeight, '截图高度', 1, 8192)
  if (meta.derivedKind !== 'director-capture') fail('截图派生类型无效')
  const dataUrl = str(meta.dataUrl, '截图数据', 12 * 1024 * 1024)
  if (!dataUrl.startsWith(PNG_PREFIX) || dataUrl.length <= PNG_PREFIX.length + 32) {
    fail('截图数据不是有效 PNG')
  }
}

function validateCaptureOrigin(meta: Rec, mediaKeys: ReadonlySet<string>): void {
  if (meta.sourceNodeId !== DIRECTOR_NODE_ID) fail('截图来源节点无效')
  if (meta.sourceDirectorSchema !== DIRECTOR_SCHEMA) fail('截图导演台 schema 无效')
  if (meta.sourceDirectorVersion !== 1) fail('截图导演台版本无效')
  int(meta.sourceDirectorRevision, '截图导演台修订号', 1)
  str(meta.captureId, '截图编号')
  str(meta.cameraId, '截图机位 ID')
  str(meta.cameraName, '截图机位名称', 200)
  int(meta.cameraIndex, '截图机位序号', 1)
  oneOf(meta.cameraAspectRatio, ASPECT_RATIOS, '截图机位画幅')
  validateSourceAssets(meta.sourceAssets, mediaKeys)
  if (meta.assetReference !== undefined) {
    const ref = asRecord(meta.assetReference, '截图素材引用')
    str(ref.assetId, '素材引用 ID')
    str(ref.referenceId, '素材引用标识')
    str(ref.versionLinkId, '素材版本关联 ID')
  }
}

function validatePorts(value: unknown): void {
  const items = list(value, '节点端口', 8)
  for (const item of items) {
    const rec = asRecord(item, '节点端口')
    str(rec.id, '端口 ID')
    oneOf(rec.direction, PORT_DIRECTIONS, '端口方向')
    oneOf(rec.mediaType, PORT_TYPES, '端口媒体类型')
  }
}

type NodeMeta = { id: string; metadata: Rec }

function validateDirectorMetadata(metadata: Rec, mediaKeys: ReadonlySet<string>): void {
  const project = parseDirectorProject(metadata.directorProject)
  for (const asset of project.assets) {
    if (asset.storageKey !== undefined && !mediaKeys.has(asset.storageKey)) {
      fail(`导演台素材媒体不存在：${asset.storageKey}`)
    }
  }
}

function validateNode(value: unknown, mediaKeys: ReadonlySet<string>): NodeMeta {
  const rec = asRecord(value, '画布节点')
  const id = str(rec.id, '节点 ID')
  oneOf(rec.type, NODE_TYPES, '节点类型')
  str(rec.title, '节点标题', 2000)
  const position = asRecord(rec.position, '节点位置')
  fin(position.x, '节点横坐标')
  fin(position.y, '节点纵坐标')
  const width = fin(rec.width, '节点宽度')
  const height = fin(rec.height, '节点高度')
  if (width <= 0 || height <= 0) fail('节点尺寸必须大于 0')
  validatePorts(rec.ports)
  const metadata = asRecord(rec.metadata, '节点元数据')
  if (rec.type === 'director') validateDirectorMetadata(metadata, mediaKeys)
  else if (metadata.directorProject !== undefined) fail('非导演台节点不能保存导演台工程')
  if (typeof metadata.storageKey === 'string' && !mediaKeys.has(metadata.storageKey)) {
    fail(`节点媒体不存在：${metadata.storageKey}`)
  }
  if (metadata.derivedKind === 'director-capture') {
    validateCaptureDelivery(metadata, mediaKeys)
    validateCaptureOrigin(metadata, mediaKeys)
  }
  return { id, metadata }
}

function validateNodes(
  value: unknown,
  mediaKeys: ReadonlySet<string>,
): { ids: Set<string>; hasDirector: boolean } {
  const items = list(value, '节点列表', 128)
  const ids = new Set<string>()
  let hasDirector = false
  for (const item of items) {
    const node = validateNode(item, mediaKeys)
    if (node.id === DIRECTOR_NODE_ID) {
      const rec = item as Rec
      if (rec.type !== 'director') fail('导演台节点类型无效')
      hasDirector = true
    }
    if (ids.has(node.id)) fail(`节点 ID 重复：${node.id}`)
    ids.add(node.id)
  }
  if (!hasDirector) fail('缺少导演台节点')
  return { ids, hasDirector }
}

function validateMedia(value: unknown): Set<string> {
  const items = list(value, '媒体列表', 128)
  const keys = new Set<string>()
  for (const item of items) {
    const rec = asRecord(item, '媒体条目')
    const key = str(rec.storageKey, '媒体存储键')
    if (keys.has(key)) fail(`媒体存储键重复：${key}`)
    keys.add(key)
    str(rec.path, '媒体路径')
    str(rec.mimeType, '媒体类型', 128)
    int(rec.bytes, '媒体字节数', 0)
    if (rec.sha256 !== undefined) sha256(rec.sha256, '媒体摘要')
  }
  return keys
}

function validateEdges(value: unknown, nodeIds: ReadonlySet<string>): void {
  const items = list(value, '连线列表', 256)
  const ids = new Set<string>()
  const pairs = new Set<string>()
  for (const item of items) {
    const rec = asRecord(item, '连线')
    const id = str(rec.id, '连线 ID')
    if (ids.has(id)) fail(`连线 ID 重复：${id}`)
    ids.add(id)
    const from = str(rec.fromNodeId, '连线起点')
    const to = str(rec.toNodeId, '连线终点')
    if (!nodeIds.has(from) || !nodeIds.has(to)) fail('连线引用了不存在的节点')
    if (from === to) fail('连线不能指向自身')
    str(rec.fromPortId, '起点端口')
    str(rec.toPortId, '终点端口')
    const pair = `${from}\u0000${to}`
    if (pairs.has(pair)) fail('连线重复')
    pairs.add(pair)
  }
}

export function parseLabDocument(value: unknown): LabDocument {
  const rec = asRecord(value, '画布文档')
  const mediaKeys = validateMedia(rec.media)
  const { ids } = validateNodes(rec.nodes, mediaKeys)
  validateEdges(rec.edges, ids)
  return cloneJson(value) as LabDocument
}
