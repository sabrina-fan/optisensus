import { FRAME_PROBE_FIXTURES as F } from './fixtures.mts'
import {
  CFR_24_PRECISION,
  CFR_A_V1,
  CFR_A_V2_SAME_NAME,
  VFR_B_V1,
  secondsToMsText,
  lookupFrameByExactTime,
  type FrameOracleTable,
} from './frame-oracle.mts'
import {
  parseObservationsCsv,
  defaultTableForSample as timelineTable,
  lookupSecondsOnRawAxis,
  resolveSeekEvidence,
  summarizeObservationGroups,
  type ParsedObservation,
} from './observations.mts'

export interface CheckCase {
  name: string
  pass: boolean
  detail: unknown
}

function exactFor(r: ParsedObservation): string {
  return (F.boundaryExactRequestSeconds as Record<string, string>)[r.observationFile] ?? r.requestSeconds
}

function auditRow(r: ParsedObservation) {
  const table = timelineTable(r.sample)
  const exact = exactFor(r)
  const byRequest = lookupSecondsOnRawAxis(table, exact)
  const byRead = lookupSecondsOnRawAxis(table, r.playerReadbackSeconds)
  const bySaved = lookupSecondsOnRawAxis(table, r.savedSeconds)
  const consistent =
    byRequest === r.frameByRequest &&
    byRead === r.frameByPlayerReadback &&
    (r.frameBySavedSeconds === null || bySaved === r.frameBySavedSeconds)
  return {
    observationFile: r.observationFile,
    group: r.group,
    sample: r.sample,
    requestSeconds: r.requestSeconds,
    exactRequestSeconds: exact,
    playerReadbackSeconds: r.playerReadbackSeconds,
    savedSeconds: r.savedSeconds,
    recordedFrames: {
      byRequest: r.frameByRequest,
      byPlayerReadback: r.frameByPlayerReadback,
      bySavedSeconds: r.frameBySavedSeconds,
    },
    recomputedFrames: { byRequest, byPlayerReadback: byRead, bySavedSeconds: bySaved },
    burnedFrame: r.actualBurnedFrame,
    jpegSha256: r.jpegSha256,
    orientation:
      r.sample === 'VFR-offset' || r.sample === 'VFR-turn'
        ? '90deg（ffprobe side_data rotation=-90）'
        : '0deg',
    consistentWithRecordedReadings: consistent,
  }
}

function caseOf(name: string, actual: unknown, expected: unknown): CheckCase {
  return { name, pass: JSON.stringify(actual) === JSON.stringify(expected), detail: { actual, expected } }
}

function pickMs(table: FrameOracleTable, ms: string, rawSourceClock = false): number | '拒绝' {
  const r = lookupFrameByExactTime(table, ms, { rawSourceClock })
  return r.ok ? r.frameIndex : '拒绝'
}

function basicOracleCases(offset: FrameOracleTable): CheckCase[] {
  const out: CheckCase[] = []
  for (const [ms, exp] of [
    ['0', 0],
    ['39', 0],
    ['40', 1],
    ['750', 18],
    ['1999', 49],
    ['2000', '拒绝'],
    ['-1', '拒绝'],
  ] as const)
    out.push(caseOf(`CFR-A v1 ${ms} ms`, pickMs(CFR_A_V1, ms), exp))
  for (const [ms, exp] of [
    ['119', 1],
    ['120', 2],
    ['209', 3],
    ['210', '拒绝'],
  ] as const)
    out.push(caseOf(`VFR-B v1 归零 ${ms} ms`, pickMs(VFR_B_V1, ms), exp))
  for (const [ms, exp] of [
    ['41', 0],
    ['41.66', 0],
    ['125/3', 1],
    ['41.6666666666666666667', 1],
    ['41.67', 1],
  ] as const)
    out.push(caseOf(`24 fps ${ms} ms`, pickMs(CFR_24_PRECISION, ms), exp))
  out.push(caseOf('24 fps 截为 41 ms 误取帧 0', pickMs(CFR_24_PRECISION, '41'), 0))
  for (const [raw, norm, exp] of [
    ['619', '119', 1],
    ['620', '120', 2],
    ['709', '209', 3],
  ] as const) {
    const hit = lookupFrameByExactTime(offset, raw, { rawSourceClock: true })
    out.push(
      caseOf(
        `VFR-offset 原始 ${raw} ms 归零 ${norm} ms`,
        [hit.ok ? hit.frameIndex : -1, hit.ok ? hit.normalizedMs : ''],
        [exp, norm],
      ),
    )
  }
  return out
}

function guardAndVariantCases(offset: FrameOracleTable): CheckCase[] {
  return [
    caseOf('VFR-offset 回读 650 ms 在源时钟下为帧 3', pickMs(offset, '650', true), 3),
    caseOf('VFR-offset 归零后 150 ms 为帧 3', pickMs(offset, '150'), 3),
    caseOf(
      '同名 v2 与 v1 来源标识分离',
      CFR_A_V1.sourceSha256 !== CFR_A_V2_SAME_NAME.sourceSha256 &&
        CFR_A_V1.version !== CFR_A_V2_SAME_NAME.version,
      true,
    ),
    caseOf(
      '缺可靠末点拒绝判定',
      lookupFrameByExactTime({ ...VFR_B_V1, reliableEndKnown: false, endPts: null }, '120').ok,
      false,
    ),
    caseOf(
      '代理映射缺口拒绝判定',
      lookupFrameByExactTime({ ...VFR_B_V1, proxyMappingKnown: false }, '120').ok,
      false,
    ),
  ]
}

function frameCases(
  offset: FrameOracleTable,
  observations: ReturnType<typeof auditRow>[],
  summary: ReturnType<typeof summarizeObservationGroups>,
): CheckCase[] {
  return [
    ...basicOracleCases(offset),
    ...guardAndVariantCases(offset),
    caseOf(
      '首组与补测数量、首组缺失回读保持原样',
      [
        summary.group1.count,
        summary.group2.count,
        summary.group1.playerReadbackPresent,
        summary.group1.playerReadbackBackfilled,
      ],
      [21, 20, 0, 0],
    ),
    caseOf(
      '41 点逐行独立区间复核与 CSV 已给读数一致',
      observations.every((o) => o.consistentWithRecordedReadings) && summary.allRowsMatchIndependentIntervals,
      true,
    ),
    caseOf(
      '首组 21/21、补测回读 20/20、请求 19/20、保存 18/20',
      [
        summary.group1.byRequestHit,
        summary.group2.byPlayerReadbackHit,
        summary.group2.byRequestHit,
        summary.group2.bySavedSecondsHit,
      ],
      [21, 20, 19, 18],
    ),
  ]
}

function originalAttachmentEvidence(row709: ParsedObservation) {
  return {
    requestedSeconds: Number(row709.requestSeconds),
    readbackSeconds: Number(row709.playerReadbackSeconds),
    savedSeconds: Number(row709.savedSeconds),
    label: `${Number(row709.savedSeconds).toFixed(2)} 秒 · VFR-offset.mp4`,
    jpegSha256: row709.jpegSha256,
    note: '来自原版组件实测归档 CSV（只读引用摘要，未复制图片或代码），与精确命中证据并列保存、互不覆盖',
  }
}

function seek709EvidenceBundle(offset: FrameOracleTable, rows: ParsedObservation[]) {
  const row709 = rows.find((r) => r.observationFile === 'CY-07-edge-VFR-offset-0.709.json')
  if (!row709) throw new Error('缺少 709 ms 观测行')
  if (!row709.playerReadbackSeconds) throw new Error('缺少 709 ms 回读')
  const requestedMs = secondsToMsText(row709.requestSeconds)
  const playerReadbackMs = secondsToMsText(row709.playerReadbackSeconds)
  const seek709 = resolveSeekEvidence(offset, {
    requestedMs,
    playerReadbackMs,
    savedSeconds: row709.savedSeconds,
    clock: 'raw-source',
    expectedBurnedFrame: row709.actualBurnedFrame,
  })
  const burnInEvidence = {
    independentBurnedNumber: '帧 3（与 independentFrameTable 帧号一致）',
    orientation: '旋转 90°（side_data rotation=-90，显示方向 90deg，原编码 1920×1080 → 显示 1080×1920）',
    editListAndStart: `原始 PTS=${offset.originalPts.join(',')}，起点 startPts=${offset.originalStartPts}（${offset.originalStartMs} ms），time_base=${offset.timeBase.num}/${offset.timeBase.den}，末点 endPts=${offset.endPts} ticks`,
    proxyMapping:
      '归档原版组件直接播放原片；生产代理映射须由探测接口提供并确认映射回同一所看版本（本票离线未知）',
    independentInterval: '[150,210) ms（归零后），命中帧 3',
    originalAttachmentEvidence: originalAttachmentEvidence(row709),
  }
  return {
    rawRequestedMs: requestedMs,
    warning: seek709.warning,
    rawNormalizedRequestMs: '209',
    normalizedRequestHit: pickMs(offset, requestedMs, true),
    browserReadbackRawSourceMs: playerReadbackMs,
    browserReadbackNormalizedMs: '150',
    playerReadbackHitRaw: pickMs(offset, playerReadbackMs, true),
    playerReadbackHitNormalized: pickMs(offset, '150'),
    note: '请求秒 0.709（源 PTS 轴 709 ms，归零展示轴 209 ms）落在帧 3 源轴区间 [650,710) ms（归零 [150,210)）；播放器回读秒被钳到 0.65（源 PTS 轴 650 ms，归零 150 ms）仍在帧 3，请求秒与回读秒不一致时不按标签或截断值反推',
    seek709Judgment: seek709.judgment,
    seek709BurnedLabel: seek709.burnedLabel,
    burnInEvidence,
  }
}

export function runFrameChecks(csvText: string) {
  const rows = parseObservationsCsv(csvText)
  const exactMap = { ...F.boundaryExactRequestSeconds }
  const summary = summarizeObservationGroups(rows, exactMap, timelineTable)
  const observations = rows.map(auditRow)
  const offset = timelineTable('VFR-offset')
  return {
    samples: { CFR_A_V1, CFR_A_V2_SAME_NAME, VFR_B_V1, CFR_24_PRECISION },
    observations41: { ...summary, rows: observations },
    seek709Evidence: seek709EvidenceBundle(offset, rows),
    cases: frameCases(offset, observations, summary),
  }
}
