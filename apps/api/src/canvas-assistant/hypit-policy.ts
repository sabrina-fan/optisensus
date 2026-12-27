import { parseClockSeconds } from '../media-clock.js'
import { trimInterval } from '../mp-003-validation-common.js'
import { fields, identifier, invalidMedia } from './media-fields.js'
import type { AssistantToolDefinition } from './types.js'

export const inspectName = 'hypit_media_inspect'
const cut = 'hypit_media_cut'
const tiles = 'hypit_media_tiles'
export function hypitPermission(value: unknown) {
  return value === cut || value === tiles
}
export function permissionFor(name: string, action: unknown) {
  if (name !== inspectName) return name
  if (action === 'cut') return cut
  if (action === 'tiles') return tiles
  return name
}
export function isHypitOutput(name: string, action: unknown) {
  return name === inspectName && hypitPermission(permissionFor(name, action))
}

const seconds = { type: 'number', minimum: 0 }
const grid = { type: 'integer', minimum: 1, maximum: 10 }
const tileFields = {
  everySec: { type: 'number', minimum: 0.05 },
  everyFrame: { type: 'boolean' },
  frames: { ...grid, maximum: 200 },
  columns: grid,
  rows: grid,
  cell: { ...grid, minimum: 120, maximum: 1080 },
  labelTime: { type: 'boolean' },
}
export function inspectDefinition(base: AssistantToolDefinition, allowed: readonly string[]) {
  const legacy = allowed.includes(inspectName)
  const clip = allowed.includes(cut)
  const sheet = allowed.includes(tiles)
  if (!clip && !sheet) return legacy ? base : undefined
  const actions = [
    ...(legacy ? ['probe', 'boundaries'] : []),
    ...(clip ? ['cut'] : []),
    ...(sheet ? ['tiles'] : []),
  ]
  const properties = {
    nodeId: { type: 'string', minLength: 1, maxLength: 128 },
    action: { type: 'string', enum: actions },
    ...(legacy ? { rate: { type: 'integer' }, threshold: { type: 'number' } } : {}),
    startSec: seconds,
    endSec: seconds,
    ...(sheet ? tileFields : {}),
  }
  const description = describe(legacy, clip, sheet)
  return { ...base, description, parameters: { ...base.parameters, properties } }
}
function describe(legacy: boolean, clip: boolean, sheet: boolean) {
  return [
    legacy ? 'probe 读参数，boundaries 检测切点' : '',
    clip ? 'cut 按起止秒剪段，必填 startSec/endSec，毫秒精度，至少 0.5 秒' : '',
    sheet ? 'tiles 生成带时间标签宫格，everyFrame 与 everySec 互斥，frames 是全片上限' : '',
    '仅提案，每轮一项，须单独确认，临时结果不修改画布',
  ]
    .filter(Boolean)
    .join('。')
}

function time(value: unknown) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > Number.MAX_SAFE_INTEGER / 1000 ||
    !parseClockSeconds(value)
  )
    return invalidMedia()
  return value
}
function ms(value: unknown) {
  const t = parseClockSeconds(time(value))!
  if ((t.n * 1000n) % t.d !== 0n) return invalidMedia()
  return Number((t.n * 1000n) / t.d)
}
function integer(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    return invalidMedia()
  return value
}
function flag(value: unknown) {
  if (typeof value !== 'boolean') return invalidMedia()
  return value
}
function tileSpec(args: Record<string, unknown>) {
  fields(args, ['nodeId', 'action', 'startSec', 'endSec', ...Object.keys(tileFields)])
  const startSec = args.startSec === undefined ? 0 : time(args.startSec)
  const endSec = args.endSec === undefined ? undefined : time(args.endSec)
  if (endSec !== undefined && endSec <= startSec) invalidMedia()
  return { startSec, ...(endSec === undefined ? {} : { endSec }), ...frequency(args), ...tileGrid(args) }
}
function frequency(args: Record<string, unknown>) {
  const everyFrame = args.everyFrame === undefined ? false : flag(args.everyFrame)
  if (everyFrame && args.everySec !== undefined) invalidMedia()
  const everySec = args.everySec === undefined ? 1 : time(args.everySec)
  if (everySec < 0.05) invalidMedia()
  return {
    everyFrame,
    ...(everyFrame ? {} : { everySec }),
  }
}
function tileGrid(a: Record<string, unknown>) {
  return {
    frames: integer(a.frames === undefined ? 12 : a.frames, 1, 200),
    columns: integer(a.columns === undefined ? 4 : a.columns, 1, 10),
    rows: integer(a.rows === undefined ? 3 : a.rows, 1, 10),
    cell: integer(a.cell === undefined ? 240 : a.cell, 120, 1080),
    labelTime: a.labelTime === undefined ? true : flag(a.labelTime),
  }
}
export function outputPlan(args: Record<string, unknown>) {
  const nodeId = identifier(args.nodeId)
  if (args.action === 'cut') {
    fields(args, ['nodeId', 'action', 'startSec', 'endSec'])
    const interval = trimInterval(ms(args.startSec), ms(args.endSec))
    if (!interval) return invalidMedia()
    return { nodeId, action: 'cut' as const, maxJobs: 1, maxPages: 1, ...interval }
  }
  if (args.action !== 'tiles') return invalidMedia()
  const spec = tileSpec(args)
  return {
    nodeId,
    action: 'tiles' as const,
    spec,
    maxJobs: spec.everyFrame ? spec.frames + 1 : spec.frames * 2,
    maxPages: Math.ceil(spec.frames / (spec.columns * spec.rows)),
  }
}
export type OutputPlan = ReturnType<typeof outputPlan>
