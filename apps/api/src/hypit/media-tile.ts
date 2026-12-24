import { diagnosticOf, fail, type HypitResult } from './errors.ts'
import { frameTimestamps, inspectMedia, round3, runFfmpeg, type MediaDeps } from './media-core.ts'
import { hypitFrameIndex } from './media-probe.ts'
import { withStagedOutput } from './staging.ts'

export type TileOptions = {
  times: readonly number[]
  columns: number
  cellWidth: number
}

type TileFrame = {
  requestedAt: number
  at: number
}

export type TileResult = {
  path: string
  samples: number[]
  columns: number
  rows: number
  cellWidth: number
  frames: TileFrame[]
}

const MAX_TILE_FRAMES = 12

function checkedTileTime(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    fail('MEDIA_OUT_OF_RANGE', `拼图时间不合法：${String(value)}`)
  }
  return value
}

function validateTileCount(times: readonly number[]): void {
  if (!Array.isArray(times)) fail('MEDIA_OUT_OF_RANGE', '拼图采样数量不合法')
  if (times.length === 0 || times.length > MAX_TILE_FRAMES) {
    fail('MEDIA_OUT_OF_RANGE', '拼图采样数量不合法')
  }
}

function validateTileTimes(times: readonly number[]): void {
  validateTileCount(times)
  for (let index = 0; index < times.length; index += 1) {
    const value = checkedTileTime(times[index])
    if (index > 0 && value <= (times[index - 1] ?? 0)) {
      fail('MEDIA_OUT_OF_RANGE', '拼图时间必须严格递增')
    }
  }
}

function validateTileDimensions(columns: number, cellWidth: number): void {
  if (!Number.isInteger(columns) || columns < 1 || columns > 6) {
    fail('MEDIA_OUT_OF_RANGE', `拼图列数不合法：${columns}`)
  }
  if (!Number.isInteger(cellWidth) || cellWidth < 32 || cellWidth > 2000) {
    fail('MEDIA_OUT_OF_RANGE', `拼图单元格宽度不合法：${cellWidth}`)
  }
}

function validateTileOptions(options: TileOptions): void {
  validateTileTimes(options.times)
  validateTileDimensions(options.columns, options.cellWidth)
}

function tileFilter(indexes: readonly number[], options: TileOptions, rows: number): string {
  const select = indexes.map((index) => `eq(n\\,${index})`).join('+')
  return "select='" + select + "',scale=" + options.cellWidth + ':-2,tile=' + options.columns + 'x' + rows
}

async function tileUnsafe(
  inputPath: string,
  options: TileOptions,
  outputPath: string,
  deps: MediaDeps,
): Promise<TileResult> {
  validateTileOptions(options)
  const info = await inspectMedia(inputPath, deps)
  const times = await frameTimestamps(inputPath, deps)
  const selected = options.times.map((requestedAt) => {
    if (requestedAt >= info.durationSeconds) {
      fail('MEDIA_OUT_OF_RANGE', `拼图采样时间超出媒体时长：${requestedAt}`)
    }
    const index = hypitFrameIndex(times, requestedAt)
    const at = times[index]
    if (at === undefined) fail('MEDIA_OUT_OF_RANGE', `拼图采样时间超出媒体时长：${requestedAt}`)
    return { requestedAt, at: round3(at), index }
  })
  const indexes = selected.map((sample) => sample.index)
  const unique = new Set(indexes)
  if (unique.size !== indexes.length) fail('MEDIA_INVALID', '拼图采样命中了重复帧')
  const rows = Math.ceil(selected.length / options.columns)
  await withStagedOutput(outputPath, 'tile.jpg', async (stagePath) => {
    await runFfmpeg(
      [
        '-y',
        '-v',
        'error',
        '-i',
        inputPath,
        '-vf',
        tileFilter(indexes, options, rows),
        '-frames:v',
        '1',
        '-q:v',
        '3',
        stagePath,
      ],
      deps,
      'ffmpeg 拼图',
    )
  })
  return {
    path: outputPath,
    samples: options.times.map((time) => round3(time)),
    columns: options.columns,
    rows,
    cellWidth: options.cellWidth,
    frames: selected.map((sample) => ({ requestedAt: round3(sample.requestedAt), at: sample.at })),
  }
}

export async function tileFrames(
  inputPath: string,
  options: TileOptions,
  outputPath: string,
  deps: MediaDeps,
): Promise<HypitResult<TileResult>> {
  try {
    return { ok: true, ...(await tileUnsafe(inputPath, options, outputPath, deps)) }
  } catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) }
  }
}
