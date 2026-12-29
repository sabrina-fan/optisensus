export const UE_BUNDLE_MODEL = {
  key: 'ue-mannequin-retopology',
  title: 'UE 人偶（重拓扑）',
  author: 'William Luque',
  source: 'https://sketchfab.com/3d-models/ue-mannequin-retopology-5394d9f894374a2ab7c57a21929ce4c2',
  license: 'Sketchfab Standard License',
  licenseUrl: 'https://sketchfab.com/licenses',
  usage: '仅限经授权的公司内部导演台使用。模型由受控服务提供，禁止独立分发。',
  mimeType: 'model/gltf-binary',
  bytes: 750464,
  sha256: '5622c6150467fb96ff70d30eb3393286131c8523feaa3b78f80515d499cb1a14',
  version: 1,
} as const

export const UE_BUNDLE_MODEL_FILE = 'ue-mannequin-retopology.glb'

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function exactMetadata(value: unknown) {
  const model = record(value)
  if (!model) return false
  return (Object.keys(UE_BUNDLE_MODEL) as (keyof typeof UE_BUNDLE_MODEL)[]).every(
    (key) => model[key] === UE_BUNDLE_MODEL[key],
  )
}

function isSharedModelRow(row: Record<string, unknown>) {
  return (
    row.source === 'ic' &&
    row.kind === 'ic-model' &&
    row.visibility === 'shared' &&
    row.key === UE_BUNDLE_MODEL.key &&
    row.title === UE_BUNDLE_MODEL.title
  )
}

function hasModelIdentity(row: Record<string, unknown>) {
  const payload = record(row.payload)
  return (
    typeof row.id === 'string' &&
    /^bnd_[a-f0-9-]{36}$/u.test(row.id) &&
    row.mediaCount === 1 &&
    Boolean(payload && exactMetadata(payload.model))
  )
}

function isModelMedia(value: unknown) {
  const media = record(value)
  return Boolean(
    media &&
    media.key === 'model' &&
    media.contentType === UE_BUNDLE_MODEL.mimeType &&
    media.bytes === UE_BUNDLE_MODEL.bytes &&
    media.sha256 === UE_BUNDLE_MODEL.sha256,
  )
}

export function ueBundleModelOf(value: unknown) {
  const row = record(value)
  if (!row || !isSharedModelRow(row) || !hasModelIdentity(row)) return undefined
  if (!Array.isArray(row.media) || row.media.length !== 1 || !isModelMedia(row.media[0])) return undefined
  return UE_BUNDLE_MODEL
}
