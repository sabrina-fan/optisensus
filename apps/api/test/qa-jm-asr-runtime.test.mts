import assert from 'node:assert/strict'
import test from 'node:test'
import { sha256Hex } from './support/assets-http-flow.mts'
import { isRecord } from './support/mp-005-simulator-shared.mts'
import { setup } from './qa-jm-asr-runtime.mts'
import { transcribe, transcriptionOf, readTranscription } from './support/jm-004-http-support.mts'

type Scene = Awaited<ReturnType<typeof setup>>

function assertWire({ orders, wav }: Scene) {
  assert.equal(orders.length, 1)
  const [body] = orders
  assert.ok(isRecord(body) && isRecord(body.input) && Array.isArray(body.input.messages))
  const message: unknown = body.input.messages[1]
  assert.ok(isRecord(message) && Array.isArray(message.content))
  const part: unknown = message.content[0]
  assert.ok(isRecord(part) && isRecord(part.input_audio))
  const audio = part.input_audio.data
  const prefix = 'data:audio/wav;base64,'
  assert.ok(typeof audio === 'string' && audio.startsWith(prefix))
  const bytes = Buffer.from(audio.slice(prefix.length), 'base64')
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE')
  assert.equal(bytes.readUInt16LE(20), 1)
  assert.equal(bytes.readUInt16LE(22), 1)
  assert.equal(bytes.readUInt32LE(24), 16000)
  assert.equal(bytes.readUInt16LE(34), 16)
  const offset = bytes.indexOf('data', 36)
  assert.ok(offset >= 36)
  assert.equal(sha256Hex(bytes.subarray(offset + 8)), sha256Hex(wav.subarray(44)))
  assert.deepEqual(body, {
    model: 'qwen-audio-3.1-asr-flash',
    input: {
      messages: [
        {
          role: 'user',
          content: [{ type: 'input_text', text: '大家好，今天和大家聊一聊。可能出现的词语：合成词，末字。' }],
        },
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              input_audio: { data: 'data:audio/wav;base64,' + bytes.toString('base64') },
            },
          ],
        },
      ],
    },
    parameters: {
      format: 'wav',
      sample_rate: '16000',
      language_hints: ['zh'],
      vocabulary: { 合成词: 3, 末字: 3 },
    },
  })
  return { byteSize: bytes.length, sha256: sha256Hex(bytes) }
}

async function verifyReceipt(scene: Scene, transcriptionId: string) {
  const { base, source } = scene
  const audio = assertWire(scene)
  const response = await base.transcription(transcriptionId)
  assert.ok('transcription' in response && isRecord(response.transcription))
  const remote = response.transcription
  assert.partialDeepStrictEqual(remote, {
    transcriptionId,
    status: 'succeeded',
    source: { sha256: source.sha256, byteSize: source.byteSize },
    normalizedAudio: { ...audio, format: 'wav', durationPts: 160000 },
  })
  const { usageId, modelInvocationId } = remote
  assert.ok(typeof usageId === 'string' && typeof modelInvocationId === 'string')
  const detail = await base.usage(usageId)
  assert.partialDeepStrictEqual(detail, {
    usageId,
    subjectKind: 'model_invocation',
    subjectId: modelInvocationId,
    state: 'unknown',
    receipts: [{ usageId, provider: 'bailian', providerRequestId: 'jm-synthetic-asr', outcome: 'succeeded' }],
  })
  assert.ok('receipts' in detail && Array.isArray(detail.receipts))
  assert.equal(detail.receipts.length, 1)
  assert.ok('totals' in detail && Array.isArray(detail.totals))
  const totals: unknown[] = detail.totals
  for (const [unit, measured, unknownCount] of [
    ['input_tokens', 31, 0],
    ['output_tokens', 11, 0],
    ['total_tokens', 42, 0],
    ['provider_fee_micros', null, 1],
  ] as const) {
    assert.deepEqual(
      totals.filter((row) => isRecord(row) && row.unit === unit),
      [{ unit, measured, estimated: null, unknownCount }],
    )
  }
  return { usageId, detail }
}

async function verifyBudget({ model, summary, base }: Scene, usageId: string) {
  const after = await summary()
  const userId = base.group.account.userId
  const accounts = after.accounts.filter(
    (row) => row.model === model && row.unit === 'total_tokens' && row.userId === userId,
  )
  assert.equal(accounts.length, 1)
  const accountId = accounts[0]?.id
  assert.ok(accountId)
  assert.partialDeepStrictEqual(accounts[0], {
    limitAmount: 1000,
    reservedAmount: 100,
    settledAmount: 0,
    availableAmount: 900,
  })
  assert.equal(after.reservations.length, 1)
  const reservationId = after.reservations[0]?.id
  assert.ok(reservationId)
  // 百炼返回令牌量但未确认费用。预留与待核流水各一笔，待核不改变余额。
  assert.equal(after.ledgerEntries.length, 2)
  const entry = (kind: string) => after.ledgerEntries.find((row) => row.kind === kind)
  assert.partialDeepStrictEqual(entry('reserve'), {
    model,
    accountId,
    userId,
    reservationId,
    reservedDelta: 100,
    settledDelta: 0,
  })
  assert.partialDeepStrictEqual(entry('review'), {
    model,
    accountId,
    userId,
    reservationId,
    reason: 'platform_usage_unknown',
    reservedDelta: 0,
    settledDelta: 0,
  })
  assert.partialDeepStrictEqual(after, {
    reservations: [
      {
        accountId,
        userId,
        model,
        unit: 'total_tokens',
        status: 'reserved',
        usageId,
        estimatedAmount: 100,
        settledAmount: 0,
      },
    ],
  })
  return after
}

function assertTranscript(row: ReturnType<typeof transcriptionOf>, script: string) {
  assert.equal(row.status, 'succeeded')
  assert.deepEqual(
    row.segments.map((s) => [s.beginMs, s.endMs]),
    [
      [0, 1200],
      [6000, 7200],
    ],
  )
  assert.equal(row.originalText, '合成词。合成词。')
  assert.equal(row.progress?.percent, 100)
  assert.equal(row.progress?.totalSeconds, 10)
  assert.equal(row.rawText, '合成詞。\n合成詞。')
  assert.partialDeepStrictEqual(row.timelineSummary, { sentenceCount: 2, wordCount: 2 })
  assert.deepEqual(
    row.backups.map((backup) => backup.text),
    [script],
  )
}

test('QA-CHANNEL JM-004 无预算无单价也记录转写原单，重启只查同一回执', { timeout: 180000 }, async (t) => {
  const scene = await setup(t, true)
  const { base, orders, summary, task, profileKey } = scene
  const { ctx, group, project } = base
  const before = await summary()
  assert.deepEqual(before.accounts, [])
  const input = {
    modelProfileKey: profileKey,
    keywords: '合成词, 末字',
    modelParameters: { hotwordWeight: 3 },
  }
  const posted = transcriptionOf(await transcribe(ctx, group, project.id, task.id, input), 202)
  const read = async () => (await readTranscription(ctx, group, project.id, task.id)).transcription
  let row = posted
  for (let n = 0; n < 12 && row.status !== 'succeeded'; n++) {
    const current = await read()
    assert.ok(current)
    assert.equal(current.transcriptionId, posted.transcriptionId)
    row = current
  }
  assertTranscript(row, task.script)
  assert.ok(posted.transcriptionId)
  const { usageId } = await verifyReceipt(scene, posted.transcriptionId)
  const after = await summary()
  assert.equal(after.accounts.length, 1)
  assert.partialDeepStrictEqual(after.accounts[0], { limitAmount: 0, reservedAmount: 0, settledAmount: 0 })
  assert.equal(after.reservations.length, 1)
  assert.partialDeepStrictEqual(after.reservations[0], { usageId, meterOnly: true, feeCurrency: 'CNY' })
  await base.restartApis()
  assert.deepEqual(await read(), row)
  assert.deepEqual(await summary(), after)
  assert.equal(orders.length, 1)
})

test(
  'QA-AI JM-004 文件转写经中台送达百炼，保留热词与两遍时间，重查不重复受理',
  { timeout: 180000 },
  async (t) => {
    const scene = await setup(t)
    const { base, orders, summary, task, profileKey } = scene
    const { ctx, group, project } = base
    const input = {
      modelProfileKey: profileKey,
      keywords: '合成词, 末字',
      modelParameters: { hotwordWeight: 3 },
    }
    const submit = (body: unknown) => transcribe(ctx, group, project.id, task.id, body)
    const read = async () => (await readTranscription(ctx, group, project.id, task.id)).transcription
    const before = await summary()
    assert.deepEqual(before.reservations, [])
    assert.deepEqual(before.ledgerEntries, [])
    const invalid = await submit({ ...input, modelParameters: { hotwordWeight: 6 } })
    assert.equal(invalid.status, 400, invalid.text)
    assert.partialDeepStrictEqual(invalid.body, { code: 'JM_MODEL_PARAMETERS_INVALID' })
    assert.equal(orders.length, 0)
    assert.deepEqual(await summary(), before)
    const authorization = 'profiles/' + profileKey + '/authorization'
    await base.post(authorization, { state: 'revoked' })
    const denied = await submit(input)
    assert.equal(denied.status, 403, denied.text)
    assert.partialDeepStrictEqual(denied.body, { code: 'JM_AUTHORIZATION_REVOKED' })
    assert.equal(await read(), null)
    assert.equal(orders.length, 0)
    assert.deepEqual(await summary(), before)
    await base.post(authorization, { state: 'active' })
    const posted = transcriptionOf(await submit(input), 202)
    assert.ok(posted.transcriptionId)
    assert.equal(posted.keywords, '合成词，末字')
    assert.equal(posted.profileKey, profileKey)
    let row = posted
    for (let i = 0; i < 12 && row.status !== 'succeeded'; i++) {
      const current = await read()
      assert.ok(current)
      assert.equal(current.transcriptionId, posted.transcriptionId)
      row = current
      assert.equal(row.error, null, JSON.stringify(row.error))
    }
    assertTranscript(row, task.script)
    const { usageId, detail } = await verifyReceipt(scene, posted.transcriptionId)
    const after = await verifyBudget(scene, usageId)
    t.diagnostic(`同源视频 SHA-256 ${scene.source.sha256}，PCM SHA-256 ${sha256Hex(scene.wav.subarray(44))}`)
    await base.restartApis()
    assert.deepEqual(await read(), row)
    assert.deepEqual(await summary(), after)
    assert.deepEqual(await base.usage(usageId), detail)
    assert.equal(orders.length, 1)
  },
)
