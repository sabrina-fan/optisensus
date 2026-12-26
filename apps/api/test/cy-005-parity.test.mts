import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseAnalysisBody } from '../src/reference-proposals/input.ts'
import { planReferenceAnalysis, matchesStoredInterval } from '../src/reference-proposals/interval.ts'
import { referenceAnalysisRecord } from '../src/reference-proposals/records.ts'

test('CY-005 提案按所选区间取五帧，片尾留 80ms，重开不能混用四帧请求', () => {
  const body = { assetId: 'video', versionId: 'v1', startSeconds: 2, endSeconds: 3.04 }
  const input = parseAnalysisBody({ ...body, sampling: 'proposal' })
  assert.ok(input)
  const probe = {
    assetVersionId: 'v1',
    sourceObjectVersion: 'v1',
    width: 640,
    height: 360,
    codedWidth: 640,
    codedHeight: 360,
    rotation: 0 as const,
    firstPts: 0,
    durationPts: 300,
    timeBaseNumerator: 1,
    timeBaseDenominator: 100,
    frameRateNumerator: 100,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: false,
    videoCodec: 'h264',
    formatName: 'mp4',
  }
  const { plans, interval } = planReferenceAnalysis(probe, input)
  assert.deepEqual(
    plans.map((p) => p.fraction),
    [0.11, 0.33, 0.56, 0.78, 0.92],
  )
  assert.deepEqual(
    plans.map((p) => p.requestedSeconds),
    ['211/100', '233/100', '64/25', '139/50', '73/25'],
  )
  const saved = referenceAnalysisRecord({
    id: 'a',
    workspaceId: 'w',
    ownerNamespace: 'n',
    workbench: 'cy',
    projectId: 'p',
    requestKey: 'r',
    bindingKey: 'b',
    sourceJson: body,
    intervalStart: interval.startSeconds,
    intervalEnd: interval.endSeconds,
    probeJson: probe,
    framesJson: plans,
    createdByUserId: 'u',
    createdAt: '2026-01-01',
  })
  assert.ok(matchesStoredInterval(probe, saved.interval, input))
  assert.equal(matchesStoredInterval(probe, saved.interval, body), false)
  assert.equal(parseAnalysisBody({ ...body, sampling: 'unknown' }), undefined)
})
