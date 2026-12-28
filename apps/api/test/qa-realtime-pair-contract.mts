import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'

const url = new URL('../../../contracts/mp-006/openapi.json', import.meta.url)
const { components } = JSON.parse(readFileSync(url, 'utf8')) as { components: object }
const ajv = new Ajv2020({ formats: fullFormats, strict: false })
ajv.addSchema({ components }, 'mp006')

export function check(name: string, value: unknown) {
  const schema = 'mp006#/components/schemas/SpeechRealtime' + name
  assert.ok(ajv.validate(schema, value), name + ' ' + ajv.errorsText())
}

export type Session = {
  transcriptionId: string
  modelInvocationId: string
  usageId: string
  status: string
  stream: { path: string }
  text: string
  finals: unknown[]
  usage: unknown
  unconfirmedRanges: unknown[]
}
export function sessionOf(data: unknown) {
  check('TranscriptionResponse', data)
  const { realtimeTranscription: view } = data as { realtimeTranscription: Session }
  assert.match(view.transcriptionId, /^srt_[\w-]+$/u)
  assert.equal(view.stream.path, '/v1/speech/realtime-transcriptions/' + view.transcriptionId + '/stream')
  return view
}
