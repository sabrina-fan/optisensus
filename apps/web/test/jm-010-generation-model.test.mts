import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jmGenerationErrorInfo, jmGenerationPath } from '../lib/jm-generation-client.ts'
import {
  artifactSummaryOf,
  attemptMetaOf,
  continuitySummaryOf,
  generationDurationOf,
  generationModeLabel,
  generationPlanLabel,
  generationResolutionForPlan,
  generationStatusLabel,
  providerSummaryOf,
  referenceLabelOf,
  referenceTraceOf,
  referencesSummaryOf,
  referencesTraceOf,
} from '../lib/jm-generation-format.ts'
import {
  parseGenerationAttemptValue,
  parseGenerationReadEnvelope,
  parseGenerationRefreshEnvelope,
  parseGenerationStopEnvelope,
  parseGenerationSubmitEnvelope,
} from '../lib/jm-generation-parse.ts'
import type { JmGenerationAttempt, JmGenerationView } from '../lib/jm-generation-types.ts'

function attemptOf(overrides: Partial<JmGenerationAttempt> = {}): JmGenerationAttempt {
  return {
    attemptId: 'jmg_attempt_one',
    segmentIndex: 1,
    mode: 'generate',
    status: 'succeeded',
    resolution: '720p',
    aspectRatio: '9:16',
    profileKey: 'video-generation',
    configVersion: 1,
    modelId: 'vendor-l-seedance-jm-generated-v1',
    durationSec: 5,
    prompt: '合成首段提示词',
    parameters: { prompt: '合成首段提示词', durationSec: 5 },
    references: [
      {
        role: 'reference',
        label: 'person',
        platformVersionId: 'av_person',
        digest: 'a'.repeat(64),
        mediaType: 'video/mp4',
      },
      {
        role: 'audio_reference',
        label: 'voice',
        platformVersionId: 'av_voice',
        digest: 'b'.repeat(64),
        mediaType: 'audio/mpeg',
      },
    ],
    continuity: null,
    invocationId: 'inv_one',
    providerRequestId: 'provider-1',
    idempotencyKey: 'web-gen:one',
    errorCode: null,
    errorMessage: null,
    stopRequested: false,
    versionId: 'jmv_one',
    versionNumber: 1,
    artifact: {
      platformVersionId: 'av_generated',
      digest: 'c'.repeat(64),
      mediaType: 'video/mp4',
      byteSize: 76844,
      width: 720,
      height: 1280,
      durationMs: 2400,
    },
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:01.000Z',
    completedAt: '2026-12-25T00:00:01.000Z',
    ...overrides,
  }
}

function generationOf(attempts: JmGenerationAttempt[] = []): JmGenerationView {
  return {
    taskId: 'jmt_one',
    taskVersion: 4,
    stopped: false,
    stoppedAt: null,
    stopReason: null,
    activeAttemptId: null,
    attempts,
  }
}

function jm008References(): JmGenerationAttempt['references'] {
  return [
    {
      role: 'reference',
      label: 'product',
      platformVersionId: 'av_product_2',
      digest: 'd'.repeat(64),
      mediaType: 'image/png',
      referenceId: 'jmr_product',
      referenceRevision: 2,
      holderId: 'jm-ref:jmr_product:2',
    },
    {
      role: 'reference',
      label: 'wardrobe',
      platformVersionId: 'av_wardrobe_1',
      digest: 'e'.repeat(64),
      mediaType: 'image/png',
      referenceId: 'jmr_wardrobe',
      referenceRevision: 1,
      holderId: 'jm-ref:jmr_wardrobe:1',
    },
    {
      role: 'reference',
      label: 'first_segment_wardrobe',
      platformVersionId: 'av_extract',
      digest: 'f'.repeat(64),
      mediaType: 'image/png',
      extractionId: 'jmwe_one',
      holderId: 'jm-wardrobe:jmwe_one',
      sourceVersionId: 'av_first',
      cropVersion: `crop-${'1'.repeat(16)}`,
    },
  ]
}

test('JM-010 解析生成状态、提交、查单与停止响应，拒绝扁平化或字段缺失的响应', () => {
  const generation = generationOf([attemptOf()])
  assert.deepEqual(parseGenerationReadEnvelope({ status: 'ok', generation }), generation)
  assert.equal(parseGenerationReadEnvelope({ status: 'ok', ...generation }), undefined)
  assert.equal(parseGenerationReadEnvelope({ status: 'ok' }), undefined)
  assert.equal(
    parseGenerationReadEnvelope({ status: 'ok', generation: { ...generation, taskVersion: 0 } }),
    undefined,
  )

  const submitted = parseGenerationSubmitEnvelope({
    status: 'ok',
    replayed: false,
    generation,
    attempt: attemptOf(),
  })
  assert.equal(submitted?.replayed, false)
  assert.equal(submitted?.attempt.attemptId, 'jmg_attempt_one')
  assert.equal(
    parseGenerationSubmitEnvelope({ status: 'ok', generation, attempt: attemptOf() }),
    undefined,
    '提交响应必须带有 replayed 布尔值',
  )
  assert.equal(
    parseGenerationSubmitEnvelope({
      status: 'ok',
      replayed: false,
      generation,
      attempt: attemptOf({ aspectRatio: '16:9' as JmGenerationAttempt['aspectRatio'] }),
    }),
    undefined,
    '只接受 9:16 竖屏比例',
  )

  const pending = attemptOf({
    status: 'pending',
    versionId: null,
    versionNumber: null,
    artifact: null,
    completedAt: null,
  })
  const refreshed = parseGenerationRefreshEnvelope({ status: 'ok', generation, attempt: pending })
  assert.equal(refreshed?.attempt.status, 'pending')
  assert.equal(refreshed?.attempt.artifact, null)
  assert.equal(parseGenerationRefreshEnvelope({ status: 'ok', generation }), undefined)

  const stopped = parseGenerationStopEnvelope({ status: 'ok', generation, attempt: null })
  assert.equal(stopped?.attempt, null)
  assert.equal(
    parseGenerationStopEnvelope({ status: 'ok', generation, attempt: attemptOf({ status: 'succeeded' }) })
      ?.attempt?.status,
    'succeeded',
  )
  assert.equal(parseGenerationAttemptValue(undefined), undefined)
  assert.equal(parseGenerationAttemptValue(attemptOf())?.segmentIndex, 1)
})

test('JM-010 解析 JM-008 参考版本元数据并拒绝非法字段', () => {
  const references = [...attemptOf().references, ...jm008References()]
  const parsed = parseGenerationReadEnvelope({
    status: 'ok',
    generation: generationOf([attemptOf({ references })]),
  })
  assert.deepEqual(parsed?.attempts[0]?.references, references)

  const base = jm008References()[0]!
  const extraction = jm008References()[2]!
  const invalids = [
    { ...base, referenceRevision: 0 },
    { ...base, holderId: '' },
    { ...extraction, extractionId: 7 },
    { ...extraction, cropVersion: '' },
    { ...base, label: 'unknown' },
    { ...base, segmentIndex: -1 },
  ]
  for (const invalid of invalids) {
    assert.equal(
      parseGenerationReadEnvelope({
        status: 'ok',
        generation: generationOf([attemptOf({ references: [invalid as never] })]),
      }),
      undefined,
      `拒绝非法参考字段：${JSON.stringify(invalid)}`,
    )
  }
})

test('JM-010 生成编排展示文案覆盖口播首段、后续段、带看与引用', () => {
  assert.equal(generationStatusLabel('none'), '尚未提交')
  assert.equal(generationStatusLabel('pending'), '排队中')
  assert.equal(generationStatusLabel('uncertain'), '待核对')
  assert.equal(generationModeLabel('generate'), '首次生成')
  assert.equal(generationModeLabel('replace'), '单段替换')
  assert.equal(generationResolutionForPlan('narration', 0), '720p')
  assert.equal(generationResolutionForPlan('narration', 1), '480p')
  assert.equal(generationResolutionForPlan('tour', 0), '480p')
  assert.equal(generationPlanLabel('narration', 0), '720p 标准生成（口播首段）')
  assert.equal(generationPlanLabel('narration', 1), '480p 样片生成（引用第一段尾帧）')
  assert.equal(generationPlanLabel('tour', 0), '480p 样片生成（按带看路线）')

  const references = attemptOf().references
  assert.equal(referenceLabelOf(references[0]!), '人物')
  assert.equal(referenceLabelOf(references[1]!), '音色')
  assert.equal(
    referenceLabelOf({
      role: 'reference',
      label: 'tail_frame',
      platformVersionId: 'av_tail',
      digest: 'd'.repeat(64),
      mediaType: 'image/png',
    }),
    '第一段尾帧',
  )
  assert.equal(
    referenceLabelOf({
      role: 'reference',
      label: 'previous_segment',
      platformVersionId: 'av_prev',
      digest: 'e'.repeat(64),
      mediaType: 'video/mp4',
      segmentIndex: 2,
    }),
    '前段 #2',
  )
  assert.equal(referencesSummaryOf([]), '引用：无')
  assert.equal(referencesSummaryOf(references), '引用：人物、音色')
})

test('JM-010 生成编排展示 JM-008 参考标签、版本追踪与非法状态', () => {
  const extra = jm008References()
  assert.equal(referenceLabelOf(extra[0]!), '产品')
  assert.equal(referenceLabelOf(extra[1]!), '服装参考')
  assert.equal(referenceLabelOf(extra[2]!), '首段上衣参考')
  assert.equal(
    referencesSummaryOf([...attemptOf().references, ...extra]),
    '引用：人物、音色、产品、服装参考、首段上衣参考',
  )
  assert.equal(
    referenceTraceOf(extra[0]!),
    '产品 av_product_2（r2，jmr_product，holder jm-ref:jmr_product:2）',
  )
  assert.equal(
    referencesTraceOf(extra),
    `参考版本：产品 av_product_2（r2，jmr_product，holder jm-ref:jmr_product:2）；服装参考 av_wardrobe_1（r1，jmr_wardrobe，holder jm-ref:jmr_wardrobe:1）；首段上衣参考 av_extract（extract jmwe_one，holder jm-wardrobe:jmwe_one，source av_first，crop-${'1'.repeat(16)}）`,
  )
  assert.equal(referencesTraceOf([]), '参考版本：无')
})

test('JM-010 回看旧请求时按原单位区分请求与回执，缺值不按请求补算', () => {
  const attempt = attemptOf()
  const describe = (durationMs: number | null) =>
    generationDurationOf({ ...attempt, artifact: { ...attempt.artifact!, durationMs } })
  assert.equal(
    describe(2400),
    '请求时长 5 秒 · 平台回执时长 2400 ms。平台可能沿用请求值，实际片长和费用需另行核实。',
  )
  const historical = attemptOf({
    durationSec: 2,
    parameters: { durationSec: 2 },
    artifact: { ...attempt.artifact!, durationMs: 2000 },
  })
  assert.match(generationDurationOf(historical), /^请求时长 2 秒 · 平台回执时长 2000 ms。平台可能沿用请求值/u)
  assert.equal(describe(null), '请求时长 5 秒 · 平台回执时长未提供')
  assert.match(describe(0), /平台回执时长 0 ms/u)
})

test('JM-010 生成编排展示文案覆盖连续性、供应商任务号与路径错误信息', () => {
  assert.equal(
    continuitySummaryOf({
      outfitMode: 'same',
      outfitCustom: '',
      previousOutfitMode: null,
      previousOutfitCustom: null,
      sameOutfit: true,
      previousSegmentIndex: 1,
      previousVersionId: 'jmv_one',
      referenceIncluded: true,
    }),
    '服装连续性：同服装（same），前段 #1，已带前段参考',
  )
  assert.equal(
    continuitySummaryOf({
      outfitMode: 'change',
      outfitCustom: '米色西装',
      previousOutfitMode: 'same',
      previousOutfitCustom: '',
      sameOutfit: false,
      previousSegmentIndex: 1,
      previousVersionId: null,
      referenceIncluded: false,
    }),
    '服装连续性：换装：米色西装，前段 #1，未带前段参考',
  )

  const attempt = attemptOf()
  assert.equal(providerSummaryOf(attempt), '供应商任务号：provider-1 · 调用：inv_one')
  assert.equal(
    providerSummaryOf(attemptOf({ providerRequestId: null, invocationId: null })),
    '供应商任务号：尚未返回',
  )
  assert.match(attemptMetaOf(attempt), /首次生成 · 720p · 9:16 · 5 秒 · video-generation v1/u)
  assert.match(artifactSummaryOf(attempt.artifact!), /720×1280 · video\/mp4 · 2400 ms · 76844 字节/u)

  assert.equal(
    jmGenerationPath('ws one', 'prj one', 'jmt/one'),
    '/api/workbench/workspaces/ws%20one/workbenches/jm/projects/prj%20one/jm/tasks/jmt%2Fone/generation',
  )
  assert.equal(jmGenerationErrorInfo(new Error('网络中断')).status, 0)
  assert.equal(jmGenerationErrorInfo(undefined).message, '请求失败，请稍后重试')
})
