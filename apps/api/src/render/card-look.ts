import { renderFail } from './errors.ts'

function readStyle(r: Record<string, unknown>, look: AnimationLook) {
  if (r.palette !== undefined) {
    if (r.palette !== 'cream' && r.palette !== 'white' && r.palette !== 'dark') invalid()
    look.palette = r.palette
  }
  if (r.captions !== undefined) {
    if (r.captions !== 'larger' && r.captions !== 'smaller') invalid()
    look.captions = r.captions
  }
}

export type LookAsset = { assetId: string; versionId: string; sha256: string; byteSize: number }
type Window = { fromFrame: number; toFrame: number }
export type AnimationLook = {
  editorRevision?: number
  original?: LookAsset
  illustrations?: Array<
    Window &
      LookAsset & {
        nodeId: string
        instance: string
        contentType: 'image/png' | 'image/jpeg'
        hidden?: boolean
      }
  >
  motions?: Array<Window & { speed?: 'faster' | 'slower' }>
  subtitles?: Array<Window & { text: string }>
  captions?: 'larger' | 'smaller'
  palette?: 'cream' | 'white' | 'dark'
}
function invalid(): never {
  renderFail('RENDER_RECIPE_INVALID', '画面调整参数无效')
}
function record(input: unknown, keys: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !keys.includes(k))
  )
    invalid()
  return input as Record<string, unknown>
}
function integer(n: unknown, max: number, min = 1): number {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < min || n > max) invalid()
  return n
}
function id(value: unknown) {
  if (typeof value !== 'string' || !/^[\w.-]{1,128}$/u.test(value)) invalid()
  return value
}
function asset(r: Record<string, unknown>, limit: number): LookAsset {
  const { sha256 } = r
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(sha256)) invalid()
  return { assetId: id(r.assetId), versionId: id(r.versionId), sha256, byteSize: integer(r.byteSize, limit) }
}
function windows<T>(input: unknown, frames: number, keys: string[], fn: (r: Record<string, unknown>) => T) {
  if (!Array.isArray(input) || input.length > 60) invalid()
  return input.map((item: unknown) => {
    const r = record(item, ['fromFrame', 'toFrame', ...keys])
    const fromFrame = integer(r.fromFrame, frames - 1, 0)
    return { fromFrame, toFrame: integer(r.toFrame, frames, fromFrame + 1), ...fn(r) }
  })
}
const assetFields = ['assetId', 'versionId', 'sha256', 'byteSize']
function illustration(r: Record<string, unknown>) {
  const { nodeId, instance, contentType, hidden } = r
  if (
    nodeId !== 'scene-art' ||
    instance !== 'main' ||
    (contentType !== 'image/png' && contentType !== 'image/jpeg') ||
    (hidden !== undefined && typeof hidden !== 'boolean')
  )
    invalid()
  return {
    ...asset(r, 8388608),
    nodeId,
    instance,
    contentType,
    ...(hidden === undefined ? {} : { hidden }),
  } as const
}
export function parseCardLook(input: unknown, frames: number): AnimationLook {
  const r = record(input, [
    'palette',
    'captions',
    'motions',
    'illustrations',
    'subtitles',
    'original',
    'editorRevision',
  ])
  const look: AnimationLook = {}
  readStyle(r, look)
  if (r.editorRevision !== undefined)
    look.editorRevision = integer(r.editorRevision, Number.MAX_SAFE_INTEGER, 0)
  if (r.original !== undefined) look.original = asset(record(r.original, assetFields), 33554432)
  if (r.illustrations !== undefined) {
    look.illustrations = windows(
      r.illustrations,
      frames,
      [...assetFields, 'nodeId', 'instance', 'contentType', 'hidden'],
      illustration,
    )
    if (look.illustrations.reduce((n, i) => n + i.byteSize, 0) > 16777216) invalid()
  }
  if (r.subtitles !== undefined)
    look.subtitles = windows(r.subtitles, frames, ['text'], (s) => {
      if (typeof s.text !== 'string' || !s.text.trim() || s.text.length > 500) invalid()
      return { text: s.text }
    })
  if (r.motions !== undefined)
    look.motions = windows(r.motions, frames, ['speed'], (m) => {
      if (m.speed === undefined) return {}
      if (m.speed !== 'slower' && m.speed !== 'faster') invalid()
      return { speed: m.speed } as const
    })
  if (!Object.keys(look).length || Boolean(look.original) !== (look.editorRevision !== undefined)) invalid()
  return look
}
