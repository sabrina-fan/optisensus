import { IDENTITY_FIELDS, exactRecord, identifierOf, integerOf, recordOf } from './values.ts'

type RecordValue = Record<string, unknown>

export type AnimationParseResult<T> = { ok: true; value: T } | { ok: false; tampered: boolean }

export type AnimationOutputInput = {
  width: number
  height: number
  fps: number
  frames: number
}

export type CreateAnimationSnapshotInput = {
  look?: { editorRevision: number }
  template: { templateId: string; version: number }
  asset: { assetId: string; versionId: string }
  output: AnimationOutputInput
}

function tamperedKeys(record: RecordValue, allowed: readonly string[]): boolean {
  return Object.keys(record)
    .filter((key) => !allowed.includes(key))
    .some((key) => IDENTITY_FIELDS.includes(key))
}

function classifiedRecord(
  value: unknown,
  allowed: readonly string[],
): { ok: true; record: RecordValue } | { ok: false; tampered: boolean } | undefined {
  const record = recordOf(value)
  if (!record) return { ok: false, tampered: false }
  if (tamperedKeys(record, allowed)) return { ok: false, tampered: true }
  return exactRecord(value, allowed) ? { ok: true, record } : { ok: false, tampered: false }
}

function positiveInteger(value: unknown): number | undefined {
  return integerOf(value, 1, Number.MAX_SAFE_INTEGER)
}

function parseTemplateInput(value: unknown): CreateAnimationSnapshotInput['template'] | undefined {
  const parsed = classifiedRecord(value, ['templateId', 'version'])
  if (!parsed?.ok) return undefined
  const templateId = identifierOf(parsed.record.templateId)
  const version = positiveInteger(parsed.record.version)
  if (!templateId || version === undefined) return undefined
  return { templateId, version }
}

function parseAssetInput(value: unknown): CreateAnimationSnapshotInput['asset'] | undefined {
  const parsed = classifiedRecord(value, ['assetId', 'versionId'])
  if (!parsed?.ok) return undefined
  const assetId = identifierOf(parsed.record.assetId)
  const versionId = identifierOf(parsed.record.versionId)
  if (!assetId || !versionId) return undefined
  return { assetId, versionId }
}

function parseOutputInput(value: unknown): AnimationOutputInput | undefined {
  const parsed = classifiedRecord(value, ['width', 'height', 'fps', 'frames'])
  if (!parsed?.ok) return undefined
  const width = positiveInteger(parsed.record.width)
  const height = positiveInteger(parsed.record.height)
  const fps = positiveInteger(parsed.record.fps)
  const frames = positiveInteger(parsed.record.frames)
  if (width === undefined || height === undefined || fps === undefined || frames === undefined) {
    return undefined
  }
  return { width, height, fps, frames }
}

function parseLook(record: RecordValue) {
  if (!Object.hasOwn(record, 'look')) return {}
  const editorRevision = integerOf(
    exactRecord(record.look, ['editorRevision'])?.editorRevision,
    0,
    Number.MAX_SAFE_INTEGER,
  )
  return editorRevision === undefined ? null : { look: { editorRevision } }
}
function snapshotRecord(body: unknown) {
  const keys = ['template', 'asset', 'output']
  if (Object.hasOwn(recordOf(body) ?? {}, 'look')) keys.push('look')
  return classifiedRecord(body, keys)
}
export function parseCreateAnimationSnapshotBody(
  body: unknown,
): AnimationParseResult<CreateAnimationSnapshotInput> {
  const parsed = snapshotRecord(body)
  if (!parsed?.ok) return parsed ?? { ok: false, tampered: false }
  const template = parseTemplateInput(parsed.record.template)
  const asset = parseAssetInput(parsed.record.asset)
  const output = parseOutputInput(parsed.record.output)
  if (!template || !asset || !output) return { ok: false, tampered: false }
  const look = parseLook(parsed.record)
  if (!look) return { ok: false, tampered: false }
  return {
    ok: true,
    value: { template, asset, output, ...look },
  }
}
