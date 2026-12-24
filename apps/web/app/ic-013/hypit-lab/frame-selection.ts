export type MediaTiming = {
  durationSeconds: number
  frameRate: number
}

type MediaDiagnostic = {
  code: 'MEDIA_OUT_OF_RANGE' | 'MEDIA_INVALID'
  message: string
}

type FrameSelection = {
  requestedAt: number
  frameRate: number
  hypit: { frameIndex: number; at: number }
  canvas: { frameIndex: number; at: number }
}

export type FrameSelectionResult =
  | ({ ok: true } & FrameSelection)
  | { ok: false; diagnostic: MediaDiagnostic }

export type CutRangeResult =
  | { ok: true; start: number; end: number; seconds: number }
  | { ok: false; diagnostic: MediaDiagnostic }

type TileFrame = { requestedAt: number; at: number; frameIndex: number }

export type TileResult =
  | {
      ok: true
      times: number[]
      columns: number
      rows: number
      cellWidth: number
      frames: TileFrame[]
    }
  | { ok: false; diagnostic: MediaDiagnostic }

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function failure(code: MediaDiagnostic['code'], message: string): { ok: false; diagnostic: MediaDiagnostic } {
  return { ok: false, diagnostic: { code, message } }
}

function frameTimes(frameRate: number, durationSeconds: number): number[] {
  const count = Math.round(durationSeconds * frameRate)
  return Array.from({ length: count }, (_, index) => round3(index / frameRate))
}

function hypitFrameIndex(times: readonly number[], requestedAt: number): number {
  return times.findIndex((value) => value + 1e-6 >= requestedAt)
}

function canvasFrameIndex(requestedAt: number, frameRate: number): number {
  return Math.floor(requestedAt * frameRate + 1e-9)
}

function validRequestTime(requestedAt: number): boolean {
  return Number.isFinite(requestedAt) && requestedAt >= 0
}

export function selectFrameAt(timing: MediaTiming, requestedAt: number): FrameSelectionResult {
  if (!validRequestTime(requestedAt)) return failure('MEDIA_OUT_OF_RANGE', `取帧时间不合法：${requestedAt}`)
  if (requestedAt >= timing.durationSeconds) {
    return failure('MEDIA_OUT_OF_RANGE', `取帧时间超出媒体范围：${requestedAt}`)
  }
  const times = frameTimes(timing.frameRate, timing.durationSeconds)
  const hypitIndex = hypitFrameIndex(times, requestedAt)
  if (hypitIndex < 0) return failure('MEDIA_OUT_OF_RANGE', `取帧时间超出媒体范围：${requestedAt}`)
  const hypitAt = times[hypitIndex] ?? 0
  const canvasIndex = canvasFrameIndex(requestedAt, timing.frameRate)
  return {
    ok: true,
    requestedAt,
    frameRate: timing.frameRate,
    hypit: { frameIndex: hypitIndex, at: round3(hypitAt) },
    canvas: { frameIndex: canvasIndex, at: round3(canvasIndex / timing.frameRate) },
  }
}

export function validateCutRange(durationSeconds: number, start: number, end: number): CutRangeResult {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end) {
    return failure('MEDIA_OUT_OF_RANGE', `剪段范围不合法：${start}–${end}`)
  }
  if (end > durationSeconds + 0.001) {
    return failure('MEDIA_OUT_OF_RANGE', `剪段结束时间超出媒体时长：${end}`)
  }
  return { ok: true, start, end, seconds: round3(end - start) }
}

function tileCountValid(times: readonly number[]): boolean {
  return times.length > 0 && times.length <= 12
}

function tileTimeInvalid(times: readonly number[], index: number): boolean {
  const value = times[index]
  if (value === undefined || !Number.isFinite(value) || value < 0) return true
  if (index === 0) return false
  return value <= (times[index - 1] ?? 0)
}

function tileTimesValid(times: readonly number[]): boolean {
  if (!tileCountValid(times)) return false
  for (let index = 0; index < times.length; index += 1) {
    if (tileTimeInvalid(times, index)) return false
  }
  return true
}

function tileDimensionsValid(columns: number, cellWidth: number): boolean {
  const columnsOk = Number.isInteger(columns) && columns >= 1 && columns <= 6
  const widthOk = Number.isInteger(cellWidth) && cellWidth >= 32 && cellWidth <= 2000
  return columnsOk && widthOk
}

function resolveTileFrames(timing: MediaTiming, times: readonly number[]): TileFrame[] | MediaDiagnostic {
  const sourceTimes = frameTimes(timing.frameRate, timing.durationSeconds)
  const frames: TileFrame[] = []
  for (const requestedAt of times) {
    if (requestedAt >= timing.durationSeconds) {
      return { code: 'MEDIA_OUT_OF_RANGE', message: `拼图采样时间超出媒体时长：${requestedAt}` }
    }
    const frameIndex = hypitFrameIndex(sourceTimes, requestedAt)
    const at = sourceTimes[frameIndex]
    if (frameIndex < 0 || at === undefined) {
      return { code: 'MEDIA_OUT_OF_RANGE', message: `拼图采样时间超出媒体时长：${requestedAt}` }
    }
    frames.push({ requestedAt, at: round3(at), frameIndex })
  }
  const unique = new Set(frames.map((frame) => frame.frameIndex))
  if (unique.size !== frames.length) return { code: 'MEDIA_INVALID', message: '拼图采样命中了重复帧' }
  return frames
}

export function validateTileRequest(
  timing: MediaTiming,
  times: readonly number[],
  columns: number,
  cellWidth: number,
): TileResult {
  if (!tileTimesValid(times)) return failure('MEDIA_OUT_OF_RANGE', '拼图时间或数量不合法')
  if (!tileDimensionsValid(columns, cellWidth))
    return failure('MEDIA_OUT_OF_RANGE', '拼图列数或单元格宽度不合法')
  const resolved = resolveTileFrames(timing, times)
  if (!Array.isArray(resolved)) return { ok: false, diagnostic: resolved }
  return {
    ok: true,
    times: times.map((time) => round3(time)),
    columns,
    rows: Math.ceil(resolved.length / columns),
    cellWidth,
    frames: resolved,
  }
}
