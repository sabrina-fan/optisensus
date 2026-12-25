import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jmGenerationErrorInfo, jmGenerationPath } from '../lib/jm-generation-client.ts'
import {
  artifactSummaryOf,
  attemptMetaOf,
  continuitySummaryOf,
  generationModeLabel,
  generationPlanLabel,
  generationResolutionForPlan,
  generationStatusLabel,
  providerSummaryOf,
  referenceLabelOf,
  referencesSummaryOf,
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
      role: 'first_frame',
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
