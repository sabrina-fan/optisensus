export type Clock = {
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  endConfirmed: boolean
}
export type Spec = {
  startSec: number
  endSec?: number
  everyFrame: boolean
  everySec?: number
  frames: number
  columns: number
  rows: number
  cell: number
  labelTime: boolean
}
export type Hit = { frameNumber: number; pts: number; endPts: number }
export type Cell = Hit & { jpeg: Buffer }
export type Page = { spec: Spec; clock: Clock; frames: readonly Cell[] }

export class TileError extends Error {}

export function invalid(code = 'TILE_INVALID'): never {
  throw Object.assign(new TileError(code), { code })
}
