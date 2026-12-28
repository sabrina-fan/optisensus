import { syncCameraTargets } from './camera-target.ts'
import { UE_ACTOR, type FixtureModel } from './fixtures.ts'
import type {
  AspectRatioValue,
  DirectorAsset,
  DirectorCamera,
  DirectorObject,
  DirectorProject,
  DirectorSourceAsset,
  Vec3,
} from './model.ts'
import { ASPECT_PRESETS, ASPECT_RATIOS, DIRECTOR_SCHEMA, OBJECT_PALETTE, cloneJson } from './model.ts'

export type CameraPatch = {
  targetObjectId?: string | null
  position?: Vec3
  rotation?: Vec3
  fov?: number
  aspectRatio?: AspectRatioValue
}

export type CapturePlan = {
  camera: DirectorCamera
  width: number
  height: number
  aspectRatio: AspectRatioValue
  filename: string
}

export type NewLocalModel = {
  fileName: string
  bytes: number
  sha256: string
}

function fixtureAsset(fixture: FixtureModel, id: string, version = 1): DirectorAsset {
  return {
    id,
    kind: fixture.kind,
    name: fixture.label,
    version,
    source: fixture.kind === 'character' ? 'builtin' : 'fixture',
    sourceRef: fixture.path,
    ...(fixture.kind === 'character' ? {} : { storageKey: 'director:model:' + fixture.key }),
    mimeType: fixture.mimeType,
    bytes: fixture.bytes,
    sha256: fixture.sha256,
    color: fixture.color,
  }
}

function identityTransform(position: Vec3 = [0, 0, 0]): DirectorObject['transform'] {
  return { position: [...position], rotation: [0, 0, 0], scale: [1, 1, 1] }
}

export function defaultProject(): DirectorProject {
  return {
    schema: DIRECTOR_SCHEMA,
    version: 1,
    revision: 1,
    scene: { backgroundColor: '#101b2d', groundHeight: 0, showGrid: true },
    assets: [fixtureAsset(UE_ACTOR, 'asset_mannequin')],
    objects: [
      {
        id: 'char_1',
        assetId: 'asset_mannequin',
        name: '角色 1',
        visible: true,
        transform: identityTransform(),
      },
    ],
    cameras: [
      {
        id: 'cam_1',
        name: '机位 1',
        fov: 45,
        transform: { position: [0, 1.6, 5.5], rotation: [-5, 0, 0] },
        aspectRatio: '16:9',
      },
    ],
    activeCameraId: 'cam_1',
  }
}

function commitProject(previous: DirectorProject, draft: DirectorProject): DirectorProject {
  const before = JSON.stringify({ ...cloneJson(previous), revision: 0 })
  const after = JSON.stringify({ ...draft, revision: 0 })
  if (before === after) return previous
  return { ...draft, revision: previous.revision + 1 }
}

export function mutateProject(
  previous: DirectorProject,
  update: (draft: DirectorProject) => void,
): DirectorProject {
  const draft = cloneJson(previous)
  update(draft)
  if (draft.timeline) {
    const targets = new Set([
      ...draft.objects.map((o) => 'object:' + o.id),
      ...draft.cameras.map((c) => 'camera:' + c.id),
    ])
    draft.timeline.keys = draft.timeline.keys.filter((key) => targets.has(key.target))
  }
  syncCameraTargets(draft, previous)
  if (draft.objects.length > 128 || draft.assets.length > 128) throw new Error('场景素材或对象超过 128 个')
  return commitProject(previous, draft)
}

function nextIndex(ids: readonly string[], prefix: string): number {
  let max = 0
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue
    const suffix = id.slice(prefix.length)
    if (/^\d+$/u.test(suffix)) max = Math.max(max, Number(suffix))
  }
  return max + 1
}

export function uniqueAssetId(assets: readonly DirectorAsset[], base: string): string {
  if (!assets.some((asset) => asset.id === base)) return base
  let counter = 2
  while (assets.some((asset) => asset.id === `${base}_${counter}`)) counter += 1
  return `${base}_${counter}`
}

export function ensureFixtureAsset(draft: DirectorProject, fixture: FixtureModel): DirectorAsset {
  const existing = draft.assets.find(
    (asset) => asset.sourceRef === fixture.path && asset.kind === fixture.kind,
  )
  if (existing) return existing
  const asset = fixtureAsset(fixture, uniqueAssetId(draft.assets, `asset_${fixture.key}`))
  draft.assets.push(asset)
  return asset
}

function paletteColor(index: number): string {
  const length = OBJECT_PALETTE.length
  return OBJECT_PALETTE[((index % length) + length) % length] ?? '#5b9cf6'
}

const actorColors = [
  UE_ACTOR.color,
  '#e0524d',
  '#e91e63',
  '#f2a900',
  '#9c4dcc',
  '#12b886',
  '#00b8d9',
  '#ff7a45',
]
function characterSlotX(index: number): number {
  if (index <= 1) return 0
  const ring = Math.ceil((index - 1) / 2) * 1.25
  return index % 2 === 0 ? -ring : ring
}

function modelSlot(index: number): Vec3 {
  const side = index % 2 === 1 ? 1 : -1
  const ring = Math.floor((index - 1) / 2)
  return [side * (1.25 + ring * 0.9), 0, -0.35 + ring * 0.15]
}

function objectTransform(assetId: string, position: Vec3): DirectorObject {
  return {
    id: '',
    assetId,
    name: '',
    visible: true,
    transform: identityTransform(position),
  }
}

export function addCharacter(previous: DirectorProject): {
  project: DirectorProject
  object: DirectorObject
} {
  let objectId = ''
  const project = mutateProject(previous, (draft) => {
    const characterAsset = ensureFixtureAsset(draft, UE_ACTOR)
    const index = nextIndex(
      draft.objects.map((item) => item.id),
      'char_',
    )
    objectId = `char_${index}`
    const object = objectTransform(characterAsset.id, [characterSlotX(index), 0, 0])
    object.id = objectId
    object.name = `角色 ${index}`
    object.color = actorColors[(index - 1) % actorColors.length]!
    draft.objects.push(object)
  })
  const object = project.objects.find((item) => item.id === objectId)
  if (!object) throw new Error('角色写入失败')
  return { project, object }
}

function addFixtureObject(
  draft: DirectorProject,
  fixture: FixtureModel,
): { asset: DirectorAsset; object: DirectorObject } {
  const asset = ensureFixtureAsset(draft, fixture)
  const prefix = fixture.kind === 'character' ? 'char_' : 'model_'
  const index = nextIndex(
    draft.objects.map((item) => item.id),
    prefix,
  )
  const position = fixture.kind === 'character' ? ([characterSlotX(index), 0, 0] as Vec3) : modelSlot(index)
  const object = objectTransform(asset.id, position)
  object.id = `${prefix}${index}`
  object.name = `${fixture.label} ${index}`
  object.color = paletteColor(index + 2)
  draft.objects.push(object)
  return { asset, object }
}

export function addFixtureModel(
  previous: DirectorProject,
  fixture: FixtureModel,
): { project: DirectorProject; asset: DirectorAsset; object: DirectorObject } {
  let assetId = ''
  let objectId = ''
  const project = mutateProject(previous, (draft) => {
    const added = addFixtureObject(draft, fixture)
    assetId = added.asset.id
    objectId = added.object.id
  })
  const asset = project.assets.find((item) => item.id === assetId)
  const object = project.objects.find((item) => item.id === objectId)
  if (!asset || !object) throw new Error('模型写入失败')
  return { project, asset, object }
}

function cleanFileName(fileName: string): string {
  const base = fileName.replaceAll('\\', '/').split('/').pop() ?? ''
  const cleaned = base
    .replace(/[^\w.\-\u4e00-\u9fff]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .slice(0, 80)
  return cleaned.length > 0 ? cleaned : 'model.obj'
}

export function addLocalModel(
  previous: DirectorProject,
  input: NewLocalModel,
): { project: DirectorProject; asset: DirectorAsset; object: DirectorObject } {
  if (!Number.isSafeInteger(input.bytes) || input.bytes <= 0) throw new Error('本地模型文件为空')
  if (!/^[0-9a-f]{64}$/u.test(input.sha256)) throw new Error('本地模型摘要无效')
  if (input.bytes > 512 * 1024 || !/\.(fbx|obj)$/iu.test(input.fileName.trim()))
    throw new Error('模型格式或大小无效')
  const fileName = cleanFileName(input.fileName)
  let assetId = ''
  let objectId = ''
  const project = mutateProject(previous, (draft) => {
    const assetIndex = nextIndex(
      draft.assets.map((item) => item.id),
      'asset_local_',
    )
    assetId = `asset_local_${assetIndex}`
    const asset: DirectorAsset = {
      id: assetId,
      kind: 'model',
      name: fileName,
      version: 1,
      source: 'local',
      mimeType: /\.fbx$/iu.test(input.fileName) ? 'model/fbx' : 'model/obj',
      bytes: Math.round(input.bytes),
      sha256: input.sha256,
      color: paletteColor(assetIndex + 1),
    }
    draft.assets.push(asset)
    const objectIndex = nextIndex(
      draft.objects.map((item) => item.id),
      'model_',
    )
    objectId = `model_${objectIndex}`
    const object = objectTransform(assetId, modelSlot(objectIndex))
    object.id = objectId
    object.name = `本地模型 ${objectIndex}`
    draft.objects.push(object)
  })
  const asset = project.assets.find((item) => item.id === assetId)
  const object = project.objects.find((item) => item.id === objectId)
  if (!asset || !object) throw new Error('本地模型写入失败')
  return { project, asset, object }
}

export function addCamera(previous: DirectorProject): { project: DirectorProject; camera: DirectorCamera } {
  if (previous.cameras.length >= 32) throw new Error('最多保存 32 个机位')
  let cameraId = ''
  const project = mutateProject(previous, (draft) => {
    const index = nextIndex(
      draft.cameras.map((item) => item.id),
      'cam_',
    )
    const active = draft.cameras.find((item) => item.id === draft.activeCameraId) ?? draft.cameras[0]
    if (!active) throw new Error('导演台缺少基础机位')
    cameraId = `cam_${index}`
    const position: Vec3 = [
      active.transform.position[0] + 1.2,
      active.transform.position[1] + 0.22,
      active.transform.position[2] + 0.35,
    ]
    const rotation: Vec3 = [
      active.transform.rotation[0] - 1.5,
      active.transform.rotation[1] - 11,
      active.transform.rotation[2],
    ]
    draft.cameras.push({
      id: cameraId,
      name: `机位 ${index}`,
      fov: active.fov,
      transform: { position, rotation },
      aspectRatio: active.aspectRatio,
    })
    draft.selectedCameraIds?.push(cameraId)
    draft.activeCameraId = cameraId
  })
  const camera = project.cameras.find((item) => item.id === cameraId)
  if (!camera) throw new Error('机位写入失败')
  return { project, camera }
}

export function selectCamera(previous: DirectorProject, cameraId: string): DirectorProject {
  if (!previous.cameras.some((camera) => camera.id === cameraId)) {
    throw new Error(`机位不存在：${cameraId}`)
  }
  if (previous.activeCameraId === cameraId) return previous
  return mutateProject(previous, (draft) => {
    draft.activeCameraId = cameraId
  })
}

function validateVec3(value: Vec3, label: string): void {
  if (!Array.isArray(value) || value.length !== 3 || value.some((item) => !Number.isFinite(item))) {
    throw new Error(`${label}必须是有限三维向量`)
  }
}

export function updateCamera(
  previous: DirectorProject,
  cameraId: string,
  patch: CameraPatch,
): DirectorProject {
  const current = previous.cameras.find((camera) => camera.id === cameraId)
  if (!current) throw new Error(`机位不存在：${cameraId}`)
  if (patch.position !== undefined) validateVec3(patch.position, '机位位置')
  if (patch.rotation !== undefined) validateVec3(patch.rotation, '机位旋转')
  if (patch.fov !== undefined && (!Number.isFinite(patch.fov) || patch.fov < 10 || patch.fov > 120)) {
    throw new Error('机位视野必须在 10 到 120 度之间')
  }
  if (patch.aspectRatio !== undefined && !ASPECT_RATIOS.includes(patch.aspectRatio)) {
    throw new Error(`机位画幅不受支持：${String(patch.aspectRatio)}`)
  }
  return mutateProject(previous, (draft) => {
    const camera = draft.cameras.find((item) => item.id === cameraId)
    if (!camera || camera.locked) return
    if (patch.targetObjectId === null) delete camera.targetObjectId
    else if (patch.targetObjectId !== undefined) camera.targetObjectId = patch.targetObjectId
    if (patch.position !== undefined) camera.transform.position = [...patch.position]
    if (patch.rotation !== undefined) camera.transform.rotation = [...patch.rotation]
    if (patch.fov !== undefined) camera.fov = patch.fov
    if (patch.aspectRatio !== undefined) camera.aspectRatio = patch.aspectRatio
  })
}

export function cameraCapturePlan(
  project: DirectorProject,
  cameraId: string,
  stageAspect?: number,
): CapturePlan {
  const camera = project.cameras.find((entry) => entry.id === cameraId)
  if (!camera) throw new Error(`机位不存在：${cameraId}`)
  const preset = ASPECT_PRESETS.find((entry) => entry.value === camera.aspectRatio) ?? ASPECT_PRESETS[5]!
  let width = preset.width
  let height = preset.height
  if (preset.ratio === null) {
    const rawAspect =
      stageAspect !== undefined && Number.isFinite(stageAspect) && stageAspect > 0 ? stageAspect : 16 / 9
    const aspect = Math.min(3, Math.max(0.5, rawAspect))
    width = 1280
    height = Math.max(480, Math.min(1600, Math.round(1280 / aspect / 2) * 2))
  }
  return { camera, width, height, aspectRatio: camera.aspectRatio, filename: `${camera.name}-截图.png` }
}

export function snapshotSourceAssets(project: DirectorProject): DirectorSourceAsset[] {
  const seen = new Set<string>()
  const snapshot: DirectorSourceAsset[] = []
  for (const object of project.objects) {
    if (seen.has(object.assetId)) continue
    seen.add(object.assetId)
    const asset = project.assets.find((entry) => entry.id === object.assetId)
    if (!asset) continue
    const entry: DirectorSourceAsset = {
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      version: asset.version,
      source: asset.source,
    }
    if (asset.storageKey !== undefined) entry.storageKey = asset.storageKey
    if (asset.sha256 !== undefined) entry.sha256 = asset.sha256
    snapshot.push(entry)
  }
  return snapshot
}

export function selectedCameraIds(project: DirectorProject) {
  return project.cameras.map((c) => c.id).filter((id) => project.selectedCameraIds?.includes(id) ?? true)
}
export function selectAllCameras(project: DirectorProject, selected = true) {
  const ids = selected ? project.cameras.map((c) => c.id) : []
  if (ids.length === selectedCameraIds(project).length) return project
  return mutateProject(project, (p) => {
    p.selectedCameraIds = ids
  })
}
export function setCameraSelected(project: DirectorProject, id: string, selected: boolean) {
  if (!project.cameras.some((c) => c.id === id)) throw new Error('机位不存在')
  const ids = new Set(selectedCameraIds(project))
  if (ids.has(id) === selected) return project
  if (selected) ids.add(id)
  else ids.delete(id)
  return mutateProject(project, (p) => {
    p.selectedCameraIds = [...ids]
  })
}
