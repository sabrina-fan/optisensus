import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assertAcceptedParameters,
  assertInvalid,
  record,
  startProfileTest,
} from './support/qa-ai-asr-profile.mts'

test('JM-004 同一批热词先去重，切换权重后按业务和百炼两层上限决定能否送单', async (t) => {
  const setup = await startProfileTest(t, 'QA-AI 普通与超级热词')
  const profile = await setup('qa-wire-terms', {
    keywords: { type: 'string', required: false },
    hotwordWeight: { type: 'integer', required: false },
  })
  const terms = Array.from({ length: 60 }, (_, i) => '合成' + i)
  const keywords = terms.join('、') + '； 合成0'
  const normal = { hotwordWeight: 5 }
  const over = await profile.submit({ keywords: keywords + ',另一个词', modelParameters: normal })
  assert.equal(over.status, 400)
  assert.equal(record(over.body).code, 'JM_TRANSCRIPTION_OPTIONS_INVALID')
  assertInvalid(await profile.submit({ keywords, modelParameters: { hotwordWeight: 50 } }))
  assert.equal(profile.orders().length, 0)
  const posted = await assertAcceptedParameters(
    profile,
    { keywords, modelParameters: normal },
    {
      keywords: terms.join('，'),
      hotwordWeight: 5,
    },
  )
  assert.equal(posted.keywords, terms.join('，'))
})
