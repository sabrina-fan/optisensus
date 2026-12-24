import type {
  Fail,
  MappingFailureCode,
  PresentationGap,
  TimeBase,
  VersionMapping,
} from './positioning-types.ts'

export interface ValidatedMapping {
  ok: true
  startPts: number
  endPts: number
  timeBase: TimeBase
  burnedLabels: string[]
}

function mappingFailure(
  code: MappingFailureCode,
  reason: string,
  userPrompt: string,
): Fail<MappingFailureCode> {
  return { ok: false, code, reason, userPrompt }
}

type MappingFailure = Fail<MappingFailureCode>

function checkEnd(mapping: VersionMapping): { ok: true; endPts: number } | MappingFailure {
  if (mapping.reliableEndKnown !== true || typeof mapping.endPts !== 'number') {
    return mappingFailure(
      'last-frame-unknown',
      '末帧展示时长未知，无法判断最后一帧展示区间',
      '无法判定展示帧：末帧时长未知，未派发',
    )
  }
  if (!Number.isSafeInteger(mapping.endPts)) {
    return mappingFailure('mapping-invalid', '末点不是安全整数', '无法判定展示帧：末点无效，未派发')
  }
  return { ok: true, endPts: mapping.endPts }
}

function checkTimeBase(mapping: VersionMapping): { ok: true; timeBase: TimeBase } | MappingFailure {
  const timeBase = mapping.timeBase
  if (
    !timeBase ||
    !Number.isSafeInteger(timeBase.num) ||
    !Number.isSafeInteger(timeBase.den) ||
    timeBase.num <= 0 ||
    timeBase.den <= 0
  ) {
    return mappingFailure('mapping-invalid', '时间基准无效', '无法判定展示帧：时基无效，未派发')
  }
  return { ok: true, timeBase: { num: timeBase.num, den: timeBase.den } }
}

function checkProxyMapping(mapping: VersionMapping): MappingFailure | null {
  if (mapping.proxyMappingKnown !== true) {
    return mappingFailure(
      'mapping-invalid',
      '代理映射未知，无法映射回同一所看版本',
      '无法判定展示帧：代理映射未知，未派发',
    )
  }
  if (mapping.proxyMapping !== null && mapping.proxyMapping.mappedToSameVersion !== true) {
    return mappingFailure(
      'mapping-invalid',
      '代理映射未指向同一版本，无法确认所看版本',
      '无法判定展示帧：代理映射未对齐所看版本，未派发',
    )
  }
  return null
}

function checkFramePts(mapping: VersionMapping): { ok: true; pts: number[] } | MappingFailure {
  const pts = mapping.originalPts
  if (!Array.isArray(pts) || pts.length === 0) {
    return mappingFailure('mapping-invalid', '缺少帧表', '无法判定展示帧：缺少逐帧时间表，未派发')
  }
  if (!pts.every((value) => typeof value === 'number' && Number.isSafeInteger(value))) {
    return mappingFailure('mapping-invalid', 'PTS 不是安全整数', '无法判定展示帧：帧时间无效，未派发')
  }
  for (let index = 1; index < pts.length; index += 1) {
    if (pts[index]! <= pts[index - 1]!) {
      return mappingFailure(
        'backwards',
        '帧 PTS 出现倒退或重复，无法消解',
        '无法判定展示帧：帧时间倒退，未派发',
      )
    }
  }
  return { ok: true, pts }
}

function checkEditList(mapping: VersionMapping, startPts: number, endPts: number): MappingFailure | null {
  const editList = mapping.editList
  if (
    editList === null ||
    editList.mediaTime !== startPts ||
    editList.segmentDurationTicks !== endPts - startPts
  ) {
    return mappingFailure(
      'mapping-invalid',
      '编辑列表与帧表起点或时长不一致',
      '无法判定展示帧：编辑列表与帧表不一致，未派发',
    )
  }
  return null
}

function checkEndAfterFrames(endPts: number, pts: number[]): MappingFailure | null {
  if (endPts <= pts[pts.length - 1]!) {
    return mappingFailure('mapping-invalid', '末点必须大于最后一帧 PTS', '无法判定展示帧：末点无效，未派发')
  }
  return null
}

function validGapShape(gap: PresentationGap | null | undefined): gap is PresentationGap {
  return (
    gap !== null &&
    gap !== undefined &&
    Number.isSafeInteger(gap.startPts) &&
    Number.isSafeInteger(gap.endPts) &&
    gap.startPts < gap.endPts
  )
}

function gapWithinMapping(
  gap: PresentationGap,
  startPts: number,
  endPts: number,
  lastGapEnd: number,
): boolean {
  return gap.startPts >= startPts && gap.endPts <= endPts && gap.startPts >= lastGapEnd
}

function checkGaps(mapping: VersionMapping, startPts: number, endPts: number): MappingFailure | null {
  let lastGapEnd = startPts
  for (const gap of mapping.presentationGaps ?? []) {
    if (!validGapShape(gap) || !gapWithinMapping(gap, startPts, endPts, lastGapEnd)) {
      return mappingFailure(
        'mapping-invalid',
        '展示空隙定义无效或重叠',
        '无法判定展示帧：展示空隙定义无效，未派发',
      )
    }
    lastGapEnd = gap.endPts
  }
  return null
}

function checkLabels(
  mapping: VersionMapping,
  pts: number[],
): { ok: true; labels: string[] } | MappingFailure {
  const labels = mapping.burnedLabels ?? pts.map((_, index) => String(index))
  const valid =
    labels.length === pts.length && labels.every((label) => typeof label === 'string' && label.trim() !== '')
  if (!valid) {
    return mappingFailure('mapping-invalid', '烧录帧标签不完整', '无法判定展示帧：烧录帧标签不完整，未派发')
  }
  return { ok: true, labels }
}

export function validateMapping(mapping: VersionMapping): ValidatedMapping | MappingFailure {
  const end = checkEnd(mapping)
  if (!end.ok) return end
  const timeBase = checkTimeBase(mapping)
  if (!timeBase.ok) return timeBase
  const proxy = checkProxyMapping(mapping)
  if (proxy) return proxy
  const framePts = checkFramePts(mapping)
  if (!framePts.ok) return framePts
  const startPts = framePts.pts[0]!
  const endBoundary = checkEndAfterFrames(end.endPts, framePts.pts)
  if (endBoundary) return endBoundary
  const edit = checkEditList(mapping, startPts, end.endPts)
  if (edit) return edit
  const gaps = checkGaps(mapping, startPts, end.endPts)
  if (gaps) return gaps
  const labels = checkLabels(mapping, framePts.pts)
  if (!labels.ok) return labels
  return {
    ok: true,
    startPts,
    endPts: end.endPts,
    timeBase: timeBase.timeBase,
    burnedLabels: labels.labels,
  }
}
