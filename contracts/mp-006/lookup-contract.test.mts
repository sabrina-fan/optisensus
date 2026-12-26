import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { expect, test } from 'vitest'

const file = 'contracts/mp-006/openapi.json'
const path = '/v1/speech/transcriptions'

async function contract() {
  const doc = await SwaggerParser.dereference(file, { resolve: { external: false } })
  if (!('openapi' in doc) || !doc.paths) throw new Error('转写契约需要 OpenAPI 3')
  const submit = doc.paths[path]?.post
  const read = doc.paths[path + '/{transcriptionId}']?.get
  const lookup = doc.paths[path + '/lookup']?.post
  if (!submit || !read || !lookup) throw new Error('缺少转写接口')
  return { submit, read, lookup }
}

function requestOf(body: unknown) {
  if (!body || typeof body !== 'object' || !('content' in body)) throw new Error('缺少转写请求体')
  const request = body.content as Record<
    string,
    { schema: object; examples: Record<string, { value: object }> }
  >
  const json = request['application/json']
  if (!json) throw new Error('缺少转写 JSON')
  return json
}

test('查单支持完整受理请求，成功、查无原单及冲突均沿用原有回执', async () => {
  const { submit, read, lookup } = await contract()
  expect(lookup.operationId).toBe('lookupSpeechTranscription')
  const original = requestOf(submit.requestBody)
  const query = requestOf(lookup.requestBody)
  expect(query.schema).toMatchObject({ oneOf: [original.schema, expect.any(Object)] })
  for (const status of ['200', '400', '401', '403', '404', '503']) {
    expect(lookup.responses[status]).toEqual(read.responses[status])
  }
  expect(lookup.responses['409']).toEqual(submit.responses['409'])
})

test('只读查单只需版本和摘要，部分授权不合法，普通提交仍需完整授权', async () => {
  const { submit, lookup } = await contract()
  const ajv = new Ajv2020({ formats: fullFormats, allErrors: true, strict: false })
  const original = requestOf(submit.requestBody)
  const create = ajv.compile(original.schema)
  const query = ajv.compile(requestOf(lookup.requestBody).schema)
  const full = original.examples.submit!.value
  const partial = structuredClone(full) as { source: { readGrant: Record<string, unknown> } }
  expect(query(full)).toBe(true)
  delete partial.source.readGrant.url
  expect(query(partial)).toBe(false)
  delete partial.source.readGrant.expiresAt
  expect(query(partial)).toBe(true)
  expect(create(partial)).toBe(false)
  for (const field of ['sha256', 'byteSize', 'objectVersion']) {
    const incomplete = structuredClone(partial)
    delete incomplete.source.readGrant[field]
    expect(query(incomplete)).toBe(false)
  }
})
