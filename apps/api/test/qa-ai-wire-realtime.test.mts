import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'

function realtimeSchemas() {
  const path = new URL('../../../contracts/mp-006/openapi.json', import.meta.url)
  const { components } = JSON.parse(readFileSync(path, 'utf8')) as { components: object }
  const ajv = new Ajv2020({ formats: fullFormats, strict: false })
  const validate = (name: string) =>
    ajv.compile({ components, $ref: '#/components/schemas/SpeechRealtime' + name })
  const validFinal = validate('FinalEvent')
  const validEnd = validate('EndEvent')
  const validRead = validate('TranscriptionResponse')
  return { ajv, validFinal, validEnd, validRead }
}

// MP-006 的业务客户端尚无实时入口。只核对公开 WS 事件及查单契约，不推断上游原包。
test('MP-006 实时终包允许起点未知并保留未确认区间，缺字段或负时标应拒绝', () => {
  const { ajv, validFinal, validEnd, validRead } = realtimeSchemas()
  const receivedAt = '2026-12-27T00:00:03.000Z'
  const transcriptionId = 'srt_00000000-0000-4000-8000-000000000021'
  const segment = { index: 0, segmentKey: 'seg-1', sequence: 2, text: '合成短句。', endMs: 2202, receivedAt }
  const final = { ...segment, startMs: null }
  const view = {
    transcriptionId,
    usageId: null,
    status: 'succeeded',
    cancelRequested: false,
    purpose: 'speech.transcribe.realtime',
    profileKey: 'realtime-default',
    parameters: {},
    audio: { format: 'pcm_s16le', sampleRate: 24000, channels: 1 },
    modelInvocationId: 'inv_00000000-0000-4000-8000-000000000022',
    stream: {
      protocol: 'websocket',
      path: '/v1/speech/realtime-transcriptions/' + transcriptionId + '/stream',
    },
    partial: null,
    finals: [final],
    text: segment.text,
    usage: null,
    receipt: {
      finalPackage: true,
      providerCode: null,
      providerLogId: null,
      providerRequestId: null,
      receivedAt,
    },
    unconfirmedRanges: [
      { startMs: 0, endMs: 2208, firstSequence: 1, lastSequence: 2, reason: 'unconfirmed' },
    ],
    error: null,
    createdAt: '2026-12-27T00:00:00.000Z',
    updatedAt: receivedAt,
    completedAt: receivedAt,
  }
  const end = { type: 'end', transcriptionId, status: 'succeeded', realtimeTranscription: view }
  const read = {
    contractVersion: '0.5.0',
    traceId: 'trace-00000000-0000-4000-8000-000000000006',
    realtimeTranscription: view,
  }
  assert.ok(validFinal({ type: 'final', ...final }))
  assert.ok(validFinal({ type: 'final', ...segment, startMs: 0 }))
  assert.ok(!validFinal({ type: 'final', ...segment }))
  assert.ok(validEnd(end), ajv.errorsText(validEnd.errors))
  assert.ok(validRead(read), ajv.errorsText(validRead.errors))
  assert.ok(!validEnd({ ...end, realtimeTranscription: { ...view, finals: [segment] } }))
  assert.ok(
    !validRead({ ...read, realtimeTranscription: { ...view, finals: [{ ...segment, startMs: -1 }] } }),
  )
})
