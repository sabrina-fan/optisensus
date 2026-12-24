import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapPreviewToSource, previewCoverageDetail, previewSecondsText } from '../src/asset-preview-map.ts'
import { previewRecipeFor } from '../src/asset-preview-recipe.ts'
import { previewGeometryOf, type PreviewGeometry } from '../src/mp-003-preview.ts'
import type { ProbeResultV3 } from '../src/mp-003-contract.ts'

function probe(overrides: Partial<ProbeResultV3> = {}): ProbeResultV3 {
  return {
    assetVersionId: 'av_source',
    sourceObjectVersion: 'av_source',
    width: 1920,
    height: 1080,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 0,
    firstPts: 0,
    durationPts: 30_000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 30_000,
    frameRateNumerator: 30,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: true,
    videoCodec: 'h264',
    audioCodec: 'aac',
    formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
    ...overrides,
  }
}

function geometryOf(value: ProbeResultV3): PreviewGeometry {
  const geometry = previewGeometryOf(value)
  assert.equal(geometry.ok, true, '测试探测结果应有效')
  if (!geometry.ok) throw new Error('unreachable')
  return geometry
}

function recipeOf(value: ProbeResultV3, maxBytes = 1024) {
  return previewRecipeFor(value, geometryOf(value), maxBytes)
}

type MapResult = ReturnType<typeof mapPreviewToSource>
type MapOk = Extract<MapResult, { ok: true }>
type MapFailure = Extract<MapResult, { ok: false }>

function expectOk(result: MapResult): MapOk {
  if (!result.ok) assert.fail(`预期映射成功，实际失败: ${result.code}`)
  return result
}

function expectFailure(result: MapResult): MapFailure {
  if (result.ok) assert.fail('预期映射失败，实际成功')
  return result
}

test('预览配方将 4K 装入 1280x720 展示盒、不放大并限制帧率', () => {
  const uhd = probe({
    width: 3840,
    height: 2160,
    codedWidth: 3840,
    codedHeight: 2160,
    frameRateNumerator: 60,
    frameRateDenominator: 1,
  })
  const recipe4k = recipeOf(uhd, 1_073_741_824)
  assert.deepEqual(recipe4k, {
    id: 'optisensus-preview-box1280x720-v1:1280x720@30',
    width: 1280,
    height: 720,
    fps: 30,
    fit: 'contain',
    maxBytes: 1_073_741_824,
  })
  const ntsc = probe({
    width: 3840,
    height: 2160,
    codedWidth: 3840,
    codedHeight: 2160,
    frameRateNumerator: 30_000,
    frameRateDenominator: 1001,
  })
  assert.equal(recipeOf(ntsc).fps, 30)
  assert.equal(recipeOf(ntsc).width, 1280)
  const lowFps = probe({ frameRateNumerator: 24, frameRateDenominator: 1 })
  assert.equal(recipeOf(lowFps).fps, 24)
  const tinyFps = probe({ frameRateNumerator: 1, frameRateDenominator: 1000 })
  assert.equal(recipeOf(tinyFps).fps, 1)
  const small = probe({ width: 640, height: 360, codedWidth: 640, codedHeight: 360 })
  assert.equal(recipeOf(small).width, 640)
  assert.equal(recipeOf(small).height, 360)
  const odd = probe({ width: 1001, height: 601, codedWidth: 1001, codedHeight: 601 })
  assert.equal(recipeOf(odd).width, 1000)
  assert.equal(recipeOf(odd).height, 600)
})

test('旋转 90 度按展示方向计算代理尺寸', () => {
  const rotated = probe({
    width: 2160,
    height: 3840,
    codedWidth: 3840,
    codedHeight: 2160,
    rotation: 90,
    frameRateNumerator: 25,
    frameRateDenominator: 1,
  })
  const recipe = recipeOf(rotated)
  assert.equal(recipe.width, 404)
  assert.equal(recipe.height, 720)
  assert.equal(recipe.fps, 25)
  assert.equal(recipe.id, 'optisensus-preview-box1280x720-v1:404x720@25')
  const half = probe({
    width: 1080,
    height: 1920,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 270,
  })
  assert.equal(recipeOf(half).height, 720)
  assert.equal(recipeOf(half).width, 404)
})

test('变帧率时间映射使用源时基与首帧偏移，不依赖平均帧率', () => {
  const vfr = probe({
    firstPts: 500,
    durationPts: 4200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    frameRateNumerator: 30_000,
    frameRateDenominator: 1001,
    rotation: 90,
    width: 2160,
    height: 3840,
    codedWidth: 3840,
    codedHeight: 2160,
  })
  const proxy = {
    durationPts: 4200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  }
  const mapped = mapPreviewToSource(vfr, proxy, '1.2349')
  assert.equal(mapped.ok, true)
  if (!mapped.ok) return
  assert.deepEqual(mapped.mapping.selection.point, {
    pts: 1234,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
  assert.equal(mapped.mapping.pointSeconds, '617/500')
  assert.equal(mapped.mapping.durationSeconds, '21/5')
  assert.equal(mapped.mapping.geometry.rotation, 90)
  assert.equal(mapped.mapping.geometry.swapped, true)
  assert.deepEqual(mapped.gaps, [])
  assert.deepEqual(mapped.warnings, [])
  const otherTimeBase = probe({
    firstPts: 500,
    durationPts: 4200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 100,
    frameRateNumerator: 30_000,
    frameRateDenominator: 1001,
  })
  const sameAverage = mapPreviewToSource(otherTimeBase, proxy, '1.2349')
  assert.equal(sameAverage.ok, true)
  if (sameAverage.ok) {
    assert.equal(sameAverage.mapping.selection.point.pts, 123)
    assert.equal(sameAverage.mapping.pointSeconds, '123/100')
  }
  assert.equal(previewSecondsText(4200, 1, 1000), '21/5')
})

test('代理短于源时长形成尾部缺帧区间并明确提示', () => {
  const source = probe({
    firstPts: 500,
    durationPts: 4200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    frameRateNumerator: 30_000,
    frameRateDenominator: 1001,
  })
  const shortProxy = { durationPts: 3000, timeBaseNumerator: 1, timeBaseDenominator: 1000 }
  const coverage = previewCoverageDetail(source, shortProxy)
  assert.equal(coverage.sourceSeconds, '21/5')
  assert.equal(coverage.proxySeconds, '3')
  assert.equal(coverage.gaps.length, 1)
  assert.equal(coverage.gaps[0]?.kind, 'missing_frames')
  assert.equal(coverage.gaps[0]?.startSeconds, '3')
  assert.equal(coverage.gaps[0]?.endSeconds, '21/5')
  assert.match(coverage.gaps[0]?.prompt ?? '', /缺少代理帧/u)
  const before = expectOk(mapPreviewToSource(source, shortProxy, '2.999'))
  assert.equal(before.mapping.selection.point.pts, 2999)
  assert.equal(before.gaps.length, 1)
  const gap = expectFailure(mapPreviewToSource(source, shortProxy, '3'))
  assert.equal(gap.code, 'MISSING_FRAME')
  assert.equal(gap.status, 422)
  assert.equal(gap.reason, 'proxy_missing_frames')
  assert.equal(gap.gap?.startSeconds, '3')
  assert.equal(gap.gap?.endSeconds, '21/5')
  assert.match(gap.prompt, /3-21\/5/u)
  assert.equal(expectFailure(mapPreviewToSource(source, shortProxy, '3.5')).code, 'MISSING_FRAME')
  const end = expectFailure(mapPreviewToSource(source, shortProxy, '4.2'))
  assert.equal(end.code, 'OUT_OF_RANGE')
  assert.equal(end.status, 422)
})

test('末帧未确认保留警告并拒绝猜测，代理超长给出警告', () => {
  const unconfirmed = probe({
    durationPts: 4200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    endConfirmed: false,
    endReason: 'pts_missing',
  })
  const exact = { durationPts: 4200, timeBaseNumerator: 1, timeBaseDenominator: 1000 }
  const first = expectOk(mapPreviewToSource(unconfirmed, exact, '4.199'))
  assert.deepEqual(
    first.warnings.map((item) => item.code),
    ['END_UNCONFIRMED'],
  )
  assert.match(first.warnings[0]?.message ?? '', /pts_missing/u)
  assert.equal(first.mapping.selection.point.pts, 4199)
  assert.equal(expectFailure(mapPreviewToSource(unconfirmed, exact, '4.2')).code, 'OUT_OF_RANGE')
  assert.equal(previewCoverageDetail(unconfirmed, exact).warnings[0]?.code, 'END_UNCONFIRMED')
  const longer = { durationPts: 5000, timeBaseNumerator: 1, timeBaseDenominator: 1000 }
  const exceeding = previewCoverageDetail(probe(), longer)
  assert.deepEqual(exceeding.gaps, [])
  assert.deepEqual(
    exceeding.warnings.map((item) => item.code),
    ['PROXY_DURATION_EXCEEDS_SOURCE'],
  )
  const mapped = expectOk(mapPreviewToSource(probe(), longer, '0.5'))
  assert.deepEqual(mapped.gaps, [])
})

test('预览时间拒绝负数、越界、非法格式与无效探测', () => {
  const source = probe()
  const proxy = { durationPts: 30_000, timeBaseNumerator: 1, timeBaseDenominator: 30_000 }
  const negative = expectFailure(mapPreviewToSource(source, proxy, '-1'))
  assert.equal(negative.code, 'OUT_OF_RANGE')
  assert.equal(negative.status, 422)
  assert.match(negative.prompt, /不能为负/u)
  const invalid = expectFailure(mapPreviewToSource(source, proxy, 'abc'))
  assert.equal(invalid.code, 'INVALID_TIME')
  assert.equal(invalid.status, 400)
  assert.equal(expectFailure(mapPreviewToSource(source, proxy, 1)).code, 'OUT_OF_RANGE')
  assert.equal(expectFailure(mapPreviewToSource(source, proxy, '1')).code, 'OUT_OF_RANGE')
  const broken = probe({ width: 1080, height: 1920, rotation: 0 })
  const invalidProbe = expectFailure(mapPreviewToSource(broken, proxy, '0.1'))
  assert.equal(invalidProbe.code, 'INVALID_PROBE')
  assert.equal(invalidProbe.status, 502)
})
