import { FRAME_PROBE_FIXTURES } from './fixtures.mts'
import {
  buildFrameOracleSample,
  equalExactMs,
  lookupFrameByExactTime,
  secondsToMsText,
  type FrameOracleTable,
} from './frame-oracle.mts'

export interface ParsedObservation {
  sourceTable: string
  observationFile: string
  sample: string
  requestSeconds: string
  playerReadbackSeconds: string | null
  savedSeconds: string
  frameByRequest: number | null
  frameByPlayerReadback: number | null
  frameBySavedSeconds: number | null
  actualBurnedFrame: number
  jpegSha256: string
  group: '首组21点' | '补测20点'
}

const REQUIRED_COLUMNS = [
  '来源表',
  '观测文件',
  '样片',
  '请求秒',
  '回读秒',
  '保存秒',
  '请求对应帧',
  '回读对应帧',
  '保存秒对应帧',
  '实截图帧',
  'JPEG_SHA256',
] as const

function frameNumber(text: string): number | null {
  if (text === '') return null
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new RangeError('无效帧号 ' + text)
  return Number(text)
}

function sourceGroup(source: string) {
  if (source === 'frame-comparison.json') return '首组21点'
  if (source === 'CY-07-boundary-comparison.json') return '补测20点'
  throw new RangeError('未知观测来源 ' + source)
}

function parseCsvRow(line: string, index: number, columns: number[]): ParsedObservation {
  const values = line.split(',')
  if (values.length !== columns.length) throw new RangeError('观测表列数不符，行 ' + (index + 2))
  const cell = (i: number) => values[columns[i]!]!.trim()
  const actualBurnedFrame = frameNumber(cell(9))
  if (actualBurnedFrame === null || !/^[a-f0-9]{64}$/.test(cell(10)))
    throw new RangeError('缺少实截图帧号或 JPEG 摘要')
  return {
    sourceTable: cell(0),
    observationFile: cell(1),
    sample: cell(2),
    requestSeconds: cell(3),
    playerReadbackSeconds: cell(4) || null,
    savedSeconds: cell(5),
    frameByRequest: frameNumber(cell(6)),
    frameByPlayerReadback: frameNumber(cell(7)),
    frameBySavedSeconds: frameNumber(cell(8)),
    actualBurnedFrame,
    jpegSha256: cell(10),
    group: sourceGroup(cell(0)),
  }
}

export function parseObservationsCsv(csv: string): ParsedObservation[] {
  const [head, ...lines] = csv.trim().split(/\r?\n/)
  const header = head?.split(',').map((c) => c.trim()) ?? []
  const columns = REQUIRED_COLUMNS.map((c) => header.indexOf(c))
  if (columns.includes(-1) || header.length !== columns.length) throw new RangeError('观测表列名不符')
  const rows = lines.map((line, i) => parseCsvRow(line, i, columns))
  if (new Set(rows.map((r) => r.observationFile)).size !== rows.length) throw new RangeError('重复观测文件')
  return rows
}

export function lookupSecondsOnRawAxis(table: FrameOracleTable, secText: string | null): number | null {
  if (secText === null) return null
  const r = lookupFrameByExactTime(table, secondsToMsText(secText), { rawSourceClock: true })
  return r.ok ? r.frameIndex : null
}

interface PrecisionDifference {
  observationFile: string
  csvRequestSeconds: string
  csvLiteralFrame: number | null
  recordedRequestFrame: number | null
  exactRequest: string
}

export interface ObservationSummary {
  group1: {
    count: number
    byRequestHit: number
    playerReadbackPresent: number
    playerReadbackBackfilled: number
  }
  group2: { count: number; byPlayerReadbackHit: number; byRequestHit: number; bySavedSecondsHit: number }
  allRowsMatchIndependentIntervals: boolean
  csvLiteralPrecisionDifferences: PrecisionDifference[]
}

function exactRequestOf(r: ParsedObservation, exactMap?: Record<string, string>): string {
  return exactMap?.[r.observationFile] ?? r.requestSeconds
}

function readingConsistent(
  text: string | null,
  recorded: number | null,
  table: FrameOracleTable,
  skipWhenRecordedMissing: boolean,
): boolean {
  if (recorded === null) {
    if (text === null) return true
    const computed = lookupSecondsOnRawAxis(table, text)
    return skipWhenRecordedMissing ? computed !== null : false
  }
  if (text === null) return false
  const computed = lookupSecondsOnRawAxis(table, text)
  return computed !== null && computed === recorded
}

export function checkRowReadings(
  r: ParsedObservation,
  table: FrameOracleTable,
  exactMap?: Record<string, string>,
): boolean {
  const reqOk = readingConsistent(exactRequestOf(r, exactMap), r.frameByRequest, table, false)
  const readOk = readingConsistent(r.playerReadbackSeconds, r.frameByPlayerReadback, table, false)
  const savedOk = readingConsistent(r.savedSeconds, r.frameBySavedSeconds, table, true)
  return reqOk && readOk && savedOk
}

function precisionDifference(
  r: ParsedObservation,
  table: FrameOracleTable,
  exactMap?: Record<string, string>,
): PrecisionDifference | null {
  const exact = exactRequestOf(r, exactMap)
  if (exact === r.requestSeconds) return null
  const exactFrame = lookupSecondsOnRawAxis(table, exact)
  const literalFrame = lookupSecondsOnRawAxis(table, r.requestSeconds)
  if (exactFrame === literalFrame) return null
  return {
    observationFile: r.observationFile,
    csvRequestSeconds: r.requestSeconds,
    csvLiteralFrame: literalFrame,
    recordedRequestFrame: r.frameByRequest,
    exactRequest: exact,
  }
}

export function summarizeObservationGroups(
  rows: ParsedObservation[],
  exactMap?: Record<string, string>,
  tableForSample?: (sample: string) => FrameOracleTable,
): ObservationSummary {
  const g1 = rows.filter((r) => r.group === '首组21点')
  const g2 = rows.filter((r) => r.group === '补测20点')
  const differences: PrecisionDifference[] = []
  let allMatch = true
  for (const r of rows) {
    const table = tableForSample ? tableForSample(r.sample) : defaultTableForSample(r.sample)
    if (!checkRowReadings(r, table, exactMap)) allMatch = false
    const diff = precisionDifference(r, table, exactMap)
    if (diff) differences.push(diff)
  }
  return {
    group1: {
      count: g1.length,
      byRequestHit: g1.filter((r) => r.frameByRequest === r.actualBurnedFrame).length,
      playerReadbackPresent: g1.filter((r) => r.playerReadbackSeconds !== null).length,
      playerReadbackBackfilled: g1.filter(
        (r) => r.playerReadbackSeconds === null && r.frameByPlayerReadback !== null,
      ).length,
    },
    group2: {
      count: g2.length,
      byPlayerReadbackHit: g2.filter((r) => r.frameByPlayerReadback === r.actualBurnedFrame).length,
      byRequestHit: g2.filter((r) => r.frameByRequest === r.actualBurnedFrame).length,
      bySavedSecondsHit: g2.filter((r) => r.frameBySavedSeconds === r.actualBurnedFrame).length,
    },
    allRowsMatchIndependentIntervals: allMatch,
    csvLiteralPrecisionDifferences: differences,
  }
}

export function defaultTableForSample(sample: string): FrameOracleTable {
  const p = FRAME_PROBE_FIXTURES.sourceProbe[sample as keyof typeof FRAME_PROBE_FIXTURES.sourceProbe]
  if (!p) throw new Error(`未知样片 ${sample}`)
  const [num, den] = p.timeBase.split('/').map(Number) as [number, number]
  return buildFrameOracleSample({
    name: sample,
    version: 'probe-ffprobe',
    timeBase: { num, den },
    originalPts: [...p.pts],
    endPts: p.endPts,
    rotationDeg: p.displayRotationDeg,
    width: p.width,
    height: p.height,
  })
}

interface SeekInput {
  requestedMs: string
  playerReadbackMs: string | null
  savedSeconds: string | null
  clock: 'raw-source' | 'normalized'
  expectedBurnedFrame?: number
}

type Lookup = ReturnType<typeof lookupFrameByExactTime>

function seekJudgment(confirmed: boolean, byRead: Lookup | null, byReq: Lookup): string {
  if (confirmed) return 'player-readback-confirmed'
  if (byRead?.ok) return 'mismatch'
  if (byReq.ok) return 'request-only-unconfirmed'
  return 'cannot-determine'
}

function labelFrame(byRead: Lookup | null, byReq: Lookup): Lookup | null {
  if (byRead?.ok) return byRead
  return byReq.ok ? byReq : null
}

function labelMatchesFrame(frame: Lookup | null, expected?: number): boolean {
  if (expected === undefined) return true
  return frame !== null && frame.ok && frame.burnedLabel === String(expected)
}

function readbackWarning(playerMs: string | null, requestedMs: string): string {
  if (playerMs === null || equalExactMs(playerMs, requestedMs)) return ''
  return '请求与回读不一致：浏览器钳制位置后回读变化，实际画面以回读和截图烧录号共同核对'
}

export function resolveSeekEvidence(table: FrameOracleTable, input: SeekInput) {
  const opts = { rawSourceClock: input.clock === 'raw-source' }
  const byRequest = lookupFrameByExactTime(table, input.requestedMs, opts)
  const byRead =
    input.playerReadbackMs === null ? null : lookupFrameByExactTime(table, input.playerReadbackMs, opts)
  const bySaved =
    input.savedSeconds === null
      ? null
      : lookupFrameByExactTime(table, secondsToMsText(input.savedSeconds), opts)
  const frameForLabel = labelFrame(byRead, byRequest)
  const confirmed = Boolean(byRead?.ok) && labelMatchesFrame(frameForLabel, input.expectedBurnedFrame)
  return {
    byRequest,
    byPlayerReadback: byRead,
    bySavedSeconds: bySaved,
    judgment: seekJudgment(confirmed, byRead, byRequest),
    independentMatch: confirmed ? 'confirmed-by-player-readback' : 'cannot-determine',
    burnedLabel: frameForLabel && frameForLabel.ok ? frameForLabel.burnedLabel : 'unknown',
    warning: readbackWarning(input.playerReadbackMs, input.requestedMs),
    imageEvidence: {
      sha256Recorded: 'unknown',
      note: '独立帧表不内嵌原版截图摘要；原版附件证据按观测文件与 JPEG_SHA256 另列',
    },
  }
}
