import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { expect, test } from 'vitest'

const file = 'contracts/mp-006/openapi.json'

async function contract(resource: string, id: string) {
  const path = '/v1/speech/' + resource
  const doc = await SwaggerParser.dereference(file, { resolve: { external: false } })
  if (!('openapi' in doc) || !doc.paths) throw new Error('语音契约需要 OpenAPI 3')
  const submit = doc.paths[path]?.post
  const read = doc.paths[path + '/{' + id + '}']?.get
  const lookup = doc.paths[path + '/lookup']?.post
  if (!submit || !read || !lookup) throw new Error(resource + ' 缺少查询接口')
  return { submit, read, lookup }
}

function requestOf(body: unknown) {
  if (!body || typeof body !== 'object' || !('content' in body)) throw new Error('缺少语音请求体')
  const request = body.content as Record<
    string,
    { schema: object; examples: Record<string, { value: object }> }
  >
  const json = request['application/json']
  if (!json) throw new Error('缺少语音 JSON')
  return json
}

const orders = [
  ['transcriptions', 'transcriptionId', 'lookupSpeechTranscription'],
  ['analyses', 'analysisId', 'lookupSpeechAnalysis'],
  ['syntheses', 'synthesisId', 'lookupSpeechSynthesis'],
] as const

for (const [resource, id, operation] of orders) {
  test(operation + ' 查单支持完整受理请求，成功、查无原单及冲突均沿用原有回执', async () => {
    const { submit, read, lookup } = await contract(resource, id)
    expect(lookup.operationId).toBe(operation)
    expect(lookup.description).toContain('speech.read')
    for (const status of ['200', '400', '401', '403', '404', '503']) {
      expect(lookup.responses[status]).toEqual(read.responses[status])
    }
    expect(lookup.responses['409']).toEqual(submit.responses['409'])
    expect(lookup.responses['202']).toBeUndefined()
    const original = requestOf(submit.requestBody)
    const query = requestOf(lookup.requestBody)
    if (resource === 'syntheses') expect(query.schema).toEqual(original.schema)
    else expect(query.schema).toMatchObject({ oneOf: [original.schema, expect.any(Object)] })
  })

  test(operation + ' 校验原请求，查单可省略临时授权，普通提交仍需完整授权', async () => {
    const { submit, lookup } = await contract(resource, id)
    const ajv = new Ajv2020({ formats: fullFormats, allErrors: true, strict: false })
    const original = requestOf(submit.requestBody)
    const create = ajv.compile(original.schema)
    const query = ajv.compile(requestOf(lookup.requestBody).schema)
    const full = original.examples.submit!.value
    expect(query(full)).toBe(true)
    expect(query({ ...full, actorId: 'untrusted' })).toBe(false)
    expect(query({ ...full, idempotencyKey: '' })).toBe(false)
    if (resource === 'syntheses') {
      expect(query({ ...full, synthesis: {} })).toBe(false)
      return
    }
    const partial = structuredClone(full) as { source: { readGrant: Record<string, unknown> } }
    const grant = partial.source.readGrant
    delete grant.url
    expect(query(partial)).toBe(false)
    delete grant.expiresAt
    expect(query(partial)).toBe(true)
    expect(create(partial)).toBe(false)
    if (resource === 'analyses') expect(query({ ...partial, analysis: { bad: true } })).toBe(false)
    for (const field of ['sha256', 'byteSize', 'objectVersion']) {
      const incomplete = structuredClone(partial)
      delete incomplete.source.readGrant[field]
      expect(query(incomplete)).toBe(false)
    }
  })
}
