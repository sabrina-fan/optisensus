import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAttachEvidence } from '../app/cy-007/frame-player/attach-evidence.ts'
import { resolveFramePosition, type PlayerCandidate } from '../app/cy-007/frame-player/positioning.ts'
import { gate, sampleV1, select, version } from './support/frame-player-fixtures.mts'

function selectionContext() {
  const raw = version({ id: 'raw-v1', kind: 'material', filename: 'raw-v1.webm', marker: 'RAW' })
  const sample = version({ id: 'sample-v1', kind: 'sample', filename: 'sample-v1.webm', marker: 'SAMPLE' })
  const final = version({ id: 'final-v1', kind: 'final', filename: 'final-v1.webm', marker: 'FINAL' })
  const output = version({ id: 'output-v1', kind: 'output', filename: 'output-v1.webm', marker: 'OUT1' })
  const detailOld = version({
    id: 'detail-old',
    kind: 'output',
    filename: 'detail-old.webm',
    marker: 'DETAIL-OLD',
  })
  const detailLast = version({
    id: 'detail-last',
    kind: 'final',
    filename: 'detail-last.webm',
    marker: 'DETAIL-LAST',
  })
  const candidates: PlayerCandidate[] = [
    { version: raw, slot: 'library', order: 0 },
    { version: sample, slot: 'main', order: 1 },
    { version: final, slot: 'main', order: 2 },
    { version: output, slot: 'output', order: 3 },
    { version: detailOld, slot: 'detail', order: 4 },
    { version: detailLast, slot: 'detail', order: 5 },
    { version: raw, slot: 'detail', order: 6 },
  ]
  return { candidates, base: { candidates, projectRevision: 7, currentStage: 'sample' as const } }
}

test('主入口优先当前阶段样片或成片，未匹配取详情最后一个，不取未剪辑原片', () => {
  const { candidates, base } = selectionContext()
  const stageSample = select(base)
  assert.equal(stageSample.ok, true)
  if (stageSample.ok) {
    assert.equal(stageSample.version.id, 'sample-v1')
    assert.equal(stageSample.reason, 'stage-match')
  }

  const stageFinal = select({ ...base, currentStage: 'final' })
  assert.equal(stageFinal.ok, true)
  if (stageFinal.ok) assert.equal(stageFinal.version.id, 'final-v1')

  const noStageMatch = select({
    ...base,
    candidates: candidates.filter((candidate) => candidate.slot !== 'main'),
  })
  assert.equal(noStageMatch.ok, true)
  if (noStageMatch.ok) {
    assert.equal(noStageMatch.version.id, 'detail-last')
    assert.equal(noStageMatch.reason, 'details-last')
  }

  const raw = candidates.find((candidate) => candidate.version.id === 'raw-v1')!.version
  const onlyRaw = select({ ...base, candidates: [{ version: raw, slot: 'detail', order: 1 }] })
  assert.equal(onlyRaw.ok, false)
  if (!onlyRaw.ok) assert.equal(onlyRaw.code, 'version-unknown')
})

test('输出列表取点击自身，版本过期或不完整时提示重选', () => {
  const { base } = selectionContext()
  const clickedOutput = select({ ...base, entry: 'output', clickedOutputId: 'output-v1' })
  assert.equal(clickedOutput.ok, true)
  if (clickedOutput.ok) {
    assert.equal(clickedOutput.version.id, 'output-v1')
    assert.equal(clickedOutput.reason, 'output-click')
  }

  const missingOutput = select({ ...base, entry: 'output', clickedOutputId: 'not-found' })
  assert.equal(missingOutput.ok, false)
  if (!missingOutput.ok) assert.equal(missingOutput.code, 'output-not-found')

  const clickedSampleInsteadOfOutput = select({
    ...base,
    entry: 'output',
    clickedOutputId: 'sample-v1',
  })
  assert.equal(clickedSampleInsteadOfOutput.ok, false)

  const stale = select({ ...base, projectRevision: 8 })
  assert.equal(stale.ok, false)
  if (!stale.ok) {
    assert.equal(stale.code, 'revision-stale')
    assert.match(stale.userPrompt, /重新选择/)
  }

  const invalidVersion = { ...sampleV1, marker: '  ' }
  const invalid = select({
    ...base,
    candidates: [{ version: invalidVersion, slot: 'main', order: 1 }],
  })
  assert.equal(invalid.ok, false)
  if (!invalid.ok) assert.equal(invalid.code, 'version-unknown')
})

test('未加载、无有效尺寸或定位中提示等待', () => {
  const ready = gate()
  assert.equal(ready.enabled, true)
  assert.equal(ready.waiting, false)
  assert.deepEqual(ready.blockers, [])

  const loading = gate({ mediaLoaded: false, width: null, height: null })
  assert.equal(loading.enabled, false)
  assert.equal(loading.waiting, true)
  assert.match(loading.prompt ?? '', /加载/)
  assert.deepEqual(loading.blockers, ['media-loading'])

  const noDimensions = gate({ width: 0, height: 0 })
  assert.equal(noDimensions.enabled, false)
  assert.equal(noDimensions.waiting, true)
  assert.match(noDimensions.prompt ?? '', /尺寸/)
  assert.deepEqual(noDimensions.blockers, ['no-dimensions'])
  assert.equal(gate({ width: null, height: 360 }).enabled, false)

  const locating = gate({ locating: true })
  assert.equal(locating.enabled, false)
  assert.equal(locating.waiting, true)
  assert.match(locating.prompt ?? '', /定位/)
})

test('图片输入、忙碌、发送、任务暂停或未核对时禁用并按顺序展示首个原因', () => {
  for (const [overrides, code, text] of [
    [{ imageInputAvailable: false }, 'image-input-unavailable', /图片输入不可用/],
    [{ busy: true }, 'busy', /处理中/],
    [{ sending: true }, 'sending', /发送/],
    [{ taskPaused: true }, 'task-paused', /暂停/],
    [{ displayConfirmed: false }, 'display-unconfirmed', /未核对|画面/],
  ] as const) {
    const blocked = gate(overrides)
    assert.equal(blocked.enabled, false, code)
    assert.equal(blocked.waiting, false, code)
    assert.ok(blocked.blockers.includes(code), `应包含 ${code}`)
    assert.match(blocked.prompt ?? '', text)
  }

  const both = gate({ busy: true, taskPaused: true })
  assert.ok(both.blockers.includes('busy') && both.blockers.includes('task-paused'))

  const selectionError = gate({
    selection: {
      ok: false,
      code: 'revision-stale',
      reason: 'stale',
      userPrompt: '工程修订已更新，请重新选择版本',
    },
    mediaLoaded: false,
    width: null,
    height: null,
  })
  assert.equal(selectionError.enabled, false)
  assert.equal(selectionError.waiting, false)
  assert.match(selectionError.prompt ?? '', /重新选择/)
  assert.ok(selectionError.blockers.includes('revision-stale'))

  const specificDisplay = gate({
    displayConfirmed: false,
    displayPrompt: '无法判定展示帧：时间点超出可判定区间，未派发',
  })
  assert.match(specificDisplay.prompt ?? '', /超出可判定区间/)
})

test('附图证据记录素材版本、实际帧时间、图片与用量，区分模拟、未涉及和未知项', () => {
  const result = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '0' },
  })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const evidence = buildAttachEvidence(result, sampleV1)
  assert.equal(evidence.versionId, 'cfr24-sample-v1')
  assert.equal(evidence.filename, 'sample-cfr24-v1.webm')
  assert.equal(evidence.revision, 7)
  assert.equal(evidence.marker, 'CFR24-SAMPLE')
  assert.equal(evidence.frameIndex, 0)
  assert.equal(evidence.timeBase.den, 12000)
  assert.match(evidence.materialVersion, /sample-cfr24-v1\.webm/)
  assert.match(evidence.materialVersion, /cfr24-sample-v1/)
  assert.match(evidence.materialVersion, /修订 7/)
  assert.match(evidence.materialVersion, /CFR24-SAMPLE/)
  assert.match(evidence.actualFrameTime, /帧 #0/)
  assert.match(evidence.actualFrameTime, /时基 1\/12000/)
  assert.match(evidence.actualFrameTime, /20833\/500 ms/)
  assert.match(evidence.image, /未涉及/)
  assert.match(evidence.usage, /未涉及/)
  assert.equal(evidence.evidenceKind, '模拟')
  assert.equal(evidence.imageStatus, '未涉及')
  assert.equal(evidence.usageStatus, '未涉及')
  assert.equal(evidence.simulated, true)
  assert.ok(evidence.unknowns.length > 0)
  assert.match(evidence.status, /模拟/)
})
