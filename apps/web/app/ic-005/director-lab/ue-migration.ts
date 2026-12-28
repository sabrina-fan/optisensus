import { applyDirectorProject, projectOf } from './document.ts'
import { UE_ACTOR } from './fixtures.ts'
import { DIRECTOR_NODE_ID, type DirectorAsset, type LabDocument } from './model.ts'
import { defaultRig, prefix, readSpec } from './ue-controls.ts'

const oldModels = new Map([
  [
    '/ic-005/models/director-mannequin-original.glb',
    '0ec35f74936a421e6338521f32b1d8a46e18c3d4404c52d4fd782140883521f9',
  ],
  [
    '/ic-005/fixtures/mannequin-synth.obj',
    '472f0c802861c3b884fed9ebcefbc230bad98dc2fdaa36e331420a69c534ae29',
  ],
])

function legacyPose(asset: DirectorAsset) {
  if (asset.kind !== 'character' || asset.source === 'local') return
  const ref = asset.sourceRef ?? ''
  const hash = oldModels.get(ref)
  if (hash) {
    if (asset.sha256 !== hash) throw new Error('旧人偶版本无法确认，已保留原工程')
    return defaultRig
  }
  if (asset.source !== 'builtin' || !ref.startsWith('mannequin/v1/')) return
  const pose = prefix + ref.slice('mannequin/v1/'.length)
  readSpec(pose)
  return pose
}

function migrate(asset: DirectorAsset, sourceRef: string) {
  delete asset.storageKey
  asset.version++
  asset.name = UE_ACTOR.label
  asset.source = 'builtin'
  asset.sourceRef = sourceRef
  asset.bytes = UE_ACTOR.bytes
  asset.mimeType = UE_ACTOR.mimeType
  asset.sha256 = UE_ACTOR.sha256
}
function clearOldAliases(doc: LabDocument, aliases: Map<string, string>) {
  if (!aliases.size) return doc
  const next = structuredClone(doc)
  detachSnapshots(next, aliases)
  const retained = new Set<string>()
  JSON.stringify(next.nodes, (key, value: unknown) => {
    if (key === 'storageKey' && typeof value === 'string') retained.add(value)
    return value
  })
  next.media = next.media.filter(
    (m) => !aliases.has(m.storageKey) || retained.has(m.storageKey) || m.sha256 !== aliases.get(m.storageKey),
  )
  return next
}
export function migrateActors(doc: LabDocument, confirm: (message: string) => boolean) {
  const project = projectOf(doc)
  const aliases = new Map<string, string>()
  let changed = false
  for (const asset of project.assets) {
    const ref = legacyPose(asset)
    if (!ref) continue
    if (asset.storageKey && asset.sha256) aliases.set(asset.storageKey, asset.sha256)
    migrate(asset, ref)
    changed = true
  }
  if (!changed) return doc
  if (
    !confirm(
      '旧版角色将改用 UE 骨骼人偶。保留体型、姿势、变换、颜色、机位及历史截图，轮廓和关节位置可能变化。确认迁移？',
    )
  )
    throw new Error('已取消迁移，原工程未修改')
  project.revision++
  return clearOldAliases(applyDirectorProject(doc, project), aliases)
}

function detachSnapshots(next: LabDocument, aliases: Map<string, string>) {
  for (const node of next.nodes) {
    const { sourceAssets, derivedKind, sourceNodeId } = node.metadata
    if (
      derivedKind !== 'director-capture' ||
      sourceNodeId !== (next.directorId ?? DIRECTOR_NODE_ID) ||
      !Array.isArray(sourceAssets)
    )
      continue
    for (const item of sourceAssets) {
      if (!isSnapshot(item)) continue
      if (aliases.get(item.storageKey) === item.sha256) Reflect.deleteProperty(item, 'storageKey')
    }
  }
}
function isSnapshot(item: unknown): item is { storageKey: string; sha256: string } {
  return (
    !!item &&
    typeof item === 'object' &&
    'storageKey' in item &&
    typeof item.storageKey === 'string' &&
    'sha256' in item &&
    typeof item.sha256 === 'string'
  )
}
