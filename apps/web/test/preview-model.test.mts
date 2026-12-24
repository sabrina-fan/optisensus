import assert from 'node:assert/strict'
import { test } from 'node:test'
import { previewBasePath, PreviewClientError } from '../lib/preview-client.ts'
import {
  cleanupText,
  coverageMessages,
  isReadyPreview,
  mapErrorText,
  mappingText,
  proxySpecText,
  sourceSpecText,
  type PreviewCoverage,
  type PreviewMapping,
  type PreviewView,
} from '../lib/preview-model.ts'

const coverage: PreviewCoverage = {
  sourceSeconds: '21/5',
  proxySeconds: '3',
  gaps: [
    {
      kind: 'missing_frames',
      startSeconds: '3',
      endSeconds: '21/5',
      prompt: '代理仅覆盖到 3 秒，3-21/5 秒区间缺少代理帧。',
    },
  ],
  warnings: [
    {
      code: 'END_UNCONFIRMED',
      message: '源视频末帧时间无法确认（moov_pts_missing），尾部缺帧可能未被检测。',
    },
  ],
}

const baseView: PreviewView = {
  state: 'ready',
  assetId: 'ast_1',
  sourceVersionId: 'av_1',
  recipe: {
    id: 'optisensus-preview-box1280x720-v1:404x720@30',
    width: 404,
    height: 720,
    fps: 30,
    fit: 'contain',
  },
  source: {
    assetVersionId: 'av_1',
    width: 2160,
    height: 3840,
    codedWidth: 3840,
    codedHeight: 2160,
    rotation: 90,
    firstPts: 500,
    durationPts: 4200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    frameRateNumerator: 30_000,
    frameRateDenominator: 1001,
    endConfirmed: false,
    endReason: 'moov_pts_missing',
    durationSeconds: '21/5',
  },
  proxy: {
    versionId: 'av_proxy',
    sha256: 'a'.repeat(64),
    byteSize: 100,
    contentType: 'video/mp4',
    width: 404,
    height: 720,
    durationPts: 3000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    durationSeconds: '3',
  },
  playback: { url: 'https://example.invalid/p.mp4', method: 'GET', expiresAt: '2026-12-24T00:00:00Z' },
  lease: { id: 'pls_1', expiresAt: '2026-12-24T00:01:00Z' },
  cache: { state: 'ready', hit: true, scopeHash: 'b'.repeat(64), expiresAt: '2027-01-23T00:00:00Z' },
  coverage,
  export: {
    usesOriginal: true,
    sourceVersionId: 'av_1',
    proxyVersionId: 'av_proxy',
    message: '正式导出只读取原版本，代理仅用于浏览器预览。',
  },
}

test('预览就绪判定要求 ready 状态与代理、播放、覆盖信息', () => {
  assert.equal(isReadyPreview(baseView), true)
  assert.equal(isReadyPreview(null), false)
  assert.equal(isReadyPreview({ ...baseView, state: 'pending' }), false)
  const { proxy: _proxy, ...withoutProxy } = baseView
  assert.equal(isReadyPreview(withoutProxy as PreviewView), false)
  const { playback: _playback, ...withoutPlayback } = baseView
  assert.equal(isReadyPreview(withoutPlayback as PreviewView), false)
  const { coverage: _coverage, ...withoutCoverage } = baseView
  assert.equal(isReadyPreview(withoutCoverage as PreviewView), false)
})

test('覆盖提示合并缺帧与末帧未确认警告', () => {
  const messages = coverageMessages(coverage)
  assert.equal(messages.length, 2)
  assert.match(messages[0] ?? '', /3-21\/5 秒区间缺少代理帧/u)
  assert.match(messages[1] ?? '', /末帧时间无法确认/u)
  assert.deepEqual(coverageMessages({ ...coverage, gaps: [], warnings: [] }), [])
})

test('源片与代理参数文案保留旋转、时基与末尾确认状态', () => {
  assert.equal(
    sourceSpecText(baseView.source),
    '2160×3840 · 旋转 90° · 时基 1/1000 · 帧率 30000/1001 · 21/5 秒 · 末帧未确认（moov_pts_missing）',
  )
  const { endReason: _endReason, ...confirmedSource } = baseView.source
  assert.equal(
    sourceSpecText({ ...confirmedSource, endConfirmed: true }),
    '2160×3840 · 旋转 90° · 时基 1/1000 · 帧率 30000/1001 · 21/5 秒 · 末帧已确认',
  )
  assert.equal(proxySpecText(baseView.proxy!), '404×720 · 3 秒 · 时基 1/1000 · video/mp4')
})

test('映射成功与缺帧错误文案包含原片 PTS、时基和缺帧区间', () => {
  const mapping: PreviewMapping = {
    requestedSeconds: '12349/10000',
    pointSeconds: '617/500',
    durationSeconds: '21/5',
    timeBase: { num: 1, den: 1000 },
    selection: {
      strategy: 'pts-floor',
      point: { pts: 1234, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
    },
    gaps: coverage.gaps,
    warnings: coverage.warnings,
    export: baseView.export,
  }
  assert.equal(mappingText(mapping), '原片 PTS 1234（时基 1/1000，617/500 秒），源时长 21/5 秒')
  assert.equal(mapErrorText({ code: 'OUT_OF_RANGE', message: '越界' }), 'OUT_OF_RANGE：越界')
  assert.equal(
    mapErrorText({
      code: 'MISSING_FRAME',
      message: 'missing',
      prompt: coverage.gaps[0]!.prompt,
      gap: coverage.gaps[0]!,
    }),
    `MISSING_FRAME：${coverage.gaps[0]!.prompt}（缺帧 3-21/5 秒）`,
  )
})

test('清理结果文案区分已清理、使用中、缓存新鲜与不存在', () => {
  assert.equal(
    cleanupText({ outcome: 'removed', proxyVersionId: 'av_proxy' }),
    '已清理代理缓存并释放在用持有',
  )
  assert.equal(
    cleanupText({ outcome: 'skipped', reason: 'in_use', leaseExpiresAt: 'T1' }),
    '使用中，保留至租约到期（T1）',
  )
  assert.equal(cleanupText({ outcome: 'skipped', reason: 'fresh', expiresAt: 'T2' }), '缓存仍新鲜，保留至 T2')
  assert.equal(cleanupText({ outcome: 'absent' }), '没有可清理的代理缓存')
})

test('预览 BFF 基路径按工作空间、工作台与项目编码，错误保留缺帧上下文', () => {
  assert.equal(
    previewBasePath('ws 1', 'ic', 'proj/2'),
    '/api/workbench/workspaces/ws%201/workbenches/ic/projects/proj%2F2/assets',
  )
  const gap = coverage.gaps[0]!
  const error = new PreviewClientError('MISSING_FRAME', 'missing frames', 422, gap.prompt, gap)
  assert.equal(error.name, 'PreviewClientError')
  assert.equal(error.status, 422)
  assert.equal(error.prompt, gap.prompt)
  assert.deepEqual(error.gap, gap)
  assert.equal(new PreviewClientError('X', 'x', 400, 'x').gap, undefined)
})
