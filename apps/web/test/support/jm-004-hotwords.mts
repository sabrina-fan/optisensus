import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildTranscribePayload } from '../../lib/jm-transcription-form.ts'
import { FIELDS, speechProfile } from './jm-transcription-model-fixtures.mts'

const independentFields = {
  keywords: FIELDS.keywords,
  hotwordWeight: { type: 'integer', required: false, min: 1, max: 50 },
} as const
const independentProfile = speechProfile({ provider: 'bailian', parameters: independentFields })
const fiftyWords = Array.from({ length: 50 }, (_, i) => `词${i}`).join(',')

for (const [keywords, weight, reason] of [
  ['甲', '', '指定权重'],
  ['甲', '6', '1 至 5 或 50'],
  ['， ; ', '3', '填写热词'],
  ['乙,甲' + '𠀀'.repeat(15), '3', '15 个字符'],
  ['a b c d e f g h', '4', '7 个片段'],
  [fiftyWords + ',末', '50', '最多 50 个'],
] as const) {
  test(`JM-004 百炼独立热词校验：${reason}`, () => {
    const result = buildTranscribePayload({
      profile: independentProfile,
      transcribeModel: 'medium',
      keywords,
      values: { hotwordWeight: weight },
    })
    assert.equal(result.ok, false)
    assert.ok(result.message.includes(reason))
  })
}

test('JM-004 独立热词按归一化后的词数、码点和半角空格分段，普通模型不受限', () => {
  const input = { profile: independentProfile, transcribeModel: 'medium' }
  for (const weight of ['1', '2', '3', '4', '5', '50']) {
    const values = { hotwordWeight: weight }
    for (const keywords of ['𠀀'.repeat(15), 'a  b c d e f g', fiftyWords + ',词0']) {
      assert.equal(buildTranscribePayload({ ...input, values, keywords }).ok, true)
    }
  }
  assert.equal(buildTranscribePayload({ ...input, values: {}, keywords: '' }).ok, true)
  const profile = speechProfile({ parameters: independentFields })
  assert.equal(
    buildTranscribePayload({ ...input, profile, values: { hotwordWeight: '6' }, keywords: '甲'.repeat(16) })
      .ok,
    true,
  )
})

test('JM-004 校验档案默认权重，表单不补发权重', () => {
  const profile = speechProfile({
    provider: 'bailian',
    parameters: { ...independentFields, hotwordWeight: { ...independentFields.hotwordWeight, default: 3 } },
  })
  const input = { profile, values: {}, transcribeModel: 'medium' }
  assert.equal(buildTranscribePayload({ ...input, keywords: '' }).ok, false)
  const result = buildTranscribePayload({ ...input, keywords: '甲' })
  assert.equal(result.ok, true)
  assert.deepEqual(result.value.modelParameters, {})
})
