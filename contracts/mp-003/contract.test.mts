import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

type Body = {
  content: { 'application/json': { schema: object; examples: Record<string, { value: object }> } }
}
type Operation = { operationId: string; requestBody?: Body; responses: Record<string, Body> }
const file = 'contracts/mp-003/openapi.json'
const doc = (await SwaggerParser.validate(file, { resolve: { external: false } })) as unknown as {
  info: { version: string }
  components: { schemas: Record<string, object> }
  paths: Record<string, Record<string, Operation>>
}
const ajv = new Ajv2020({ formats: fullFormats, allErrors: true })

test('消费端契约与固定的版本和文件摘要一致', () => {
  expect(JSON.parse(readFileSync('contracts/mp-003/pin.json', 'utf8'))).toEqual({
    version: doc.info.version,
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  })
})

test('提交与按幂等键查单使用当前契约版本', () => {
  for (const name of ['FrameRequest', 'Lookup']) {
    expect(doc.components.schemas[name]).toMatchObject({
      properties: { contractVersion: { const: doc.info.version } },
    })
  }
})

for (const [path, methods] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    test(`${method.toUpperCase()} ${path} 的所有请求与响应样例符合契约`, () => {
      const bodies = Object.values(op.responses)
      if (op.requestBody) bodies.push(op.requestBody)
      for (const body of bodies) {
        const { schema, examples } = body.content['application/json']
        const validate = ajv.compile(schema)
        expect(Object.keys(examples).length).toBeGreaterThan(0)
        for (const example of Object.values(examples)) {
          expect(validate(example.value), ajv.errorsText(validate.errors)).toBe(true)
        }
      }
    })
  }
}

const submit = doc.paths['/v1/media/frame-jobs']!.post!
const examples = submit.requestBody!.content['application/json'].examples
const request = ajv.compile(doc.components.schemas.FrameRequest!)
const receipt = ajv.compile(doc.components.schemas.Execution!)
const timestamp = examples.timestamp!.value
const tail = examples.tail!.value

test('指定时间需提供非负整数毫秒，尾帧不能同时带时间', () => {
  expect(request({ ...timestamp, timeMs: 0 })).toBe(true)
  for (const timeMs of [undefined, -1, 1.5, '100']) expect(request({ ...timestamp, timeMs })).toBe(false)
  expect(request({ ...tail, timeMs: 0 })).toBe(false)
})

test('拒绝缺失归属、契约版本变化以及本地路径替代短时授权', () => {
  expect(request({ ...timestamp, context: { namespace: 'wb:cy' } })).toBe(false)
  expect(request({ ...timestamp, contractVersion: 'unknown' })).toBe(false)
  expect(request({ ...timestamp, path: '/private/clip.mp4' })).toBe(false)
  const transfer = (timestamp as { transfer: { readGrants: object[]; writeGrant: object } }).transfer
  for (const url of ['file:///private/clip.mp4', '/tmp/out.png', 'http://cos.example.invalid/out']) {
    expect(
      request({ ...timestamp, transfer: { ...transfer, readGrants: [{ ...transfer.readGrants[0], url }] } }),
    ).toBe(false)
    expect(
      request({ ...timestamp, transfer: { ...transfer, writeGrant: { ...transfer.writeGrant, url } } }),
    ).toBe(false)
  }
  expect(request({ ...timestamp, transfer: { ...transfer, readGrants: [] } })).toBe(false)
})

test('查单样例覆盖排队、执行以及所有终态', () => {
  const body = doc.paths['/v1/executions/{id}']!.get!.responses['200']!.content['application/json']
  for (const status of ['queued', 'running', 'succeeded', 'failed', 'cancelled']) {
    expect(body.examples[status]?.value).toMatchObject({ status })
  }
})

test('查单终态必须与结果一致，取消不能携带成功产物', () => {
  const done = { executionId: 'exec-1', status: 'succeeded', progress: 100 }
  const output = { sha256: 'a'.repeat(64), contentType: 'image/png', byteSize: 9 }
  expect(receipt({ ...done, output })).toBe(true)
  expect(receipt(done)).toBe(false)
  expect(receipt({ ...done, output, progress: 5 })).toBe(false)
  expect(receipt({ ...done, output, status: 'cancelled' })).toBe(false)
  expect(receipt({ ...done, status: 'failed' })).toBe(false)
})

const path = 'contracts/mp-003-v2/openapi.json'
const v2 = (await SwaggerParser.validate(path, { resolve: { external: false } })) as unknown as typeof doc
test('0.2.0 固定摘要与所有请求、响应样例一致', () => {
  expect(JSON.parse(readFileSync('contracts/mp-003-v2/pin.json', 'utf8'))).toEqual({
    version: '0.2.0',
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
  })
  expect(v2.info.version).toBe('0.2.0')
  for (const methods of Object.values(v2.paths))
    for (const op of Object.values(methods)) {
      const bodies = Object.entries(op.responses)
        .filter(([status]) => status !== '204')
        .map(([, body]) => body)
      if (op.requestBody) bodies.push(op.requestBody)
      for (const body of bodies) {
        const json = body.content['application/json']
        const validate = ajv.compile(json.schema)
        expect(Object.keys(json.examples).length).toBeGreaterThan(0)
        for (const { value } of Object.values(json.examples))
          expect(validate(value), ajv.errorsText(validate.errors)).toBe(true)
      }
    }
  expect(v2.paths['/v2/executions/lookup']!.post!.responses['204']).toBeDefined()
})
test('精确取帧边界与两版查单兼容性', () => {
  const inputs = v2.paths['/v2/media/frame-jobs']!.post!.requestBody!.content['application/json'].examples
  const frame = inputs.timestamp!.value as Record<string, unknown>
  const validate = ajv.compile(v2.components.schemas.FrameRequest!)
  for (const [schema, version] of [
    [doc, 'v1'],
    [v2, 'v2'],
  ] as const) {
    const lookup = ajv.compile(schema.components.schemas.Lookup!)
    const original =
      schema.paths['/' + version + '/executions/lookup']!.post!.requestBody!.content['application/json']
        .examples.lookup!.value
    expect(lookup({ ...original, operation: 'incorrect' })).toBe(false)
    expect(lookup({ ...original, contractVersion: undefined })).toBe(false)
  }
  const output = frame.output as { format: string; sizing: Record<string, unknown>; quality?: number }
  for (const invalid of [
    { ...frame, maxLongEdge: 1920 },
    { ...frame, selection: { strategy: 'timestamp' } },
    {
      ...frame,
      selection: { strategy: 'tail', point: { pts: 1, timeBaseNumerator: 1, timeBaseDenominator: 1 } },
    },
    { ...frame, output: { ...output, sizing: { mode: 'long-edge', maxLongEdge: 8193 } } },
    { ...frame, output: { ...output, format: 'png' } },
    { ...frame, output: { ...output, quality: 0 } },
    { ...frame, output: { ...output, quality: 101 } },
    { ...frame, output: { ...output, format: 'webp' } },
    { ...frame, output: undefined },
  ])
    expect(validate(invalid)).toBe(false)
  const transfer = frame.transfer as {
    readGrants: Record<string, unknown>[]
    writeGrant: Record<string, unknown>
  }
  const source = transfer.readGrants[0]!
  for (const readGrants of [
    [{ ...source, objectVersion: undefined }],
    [{ ...source, role: 'unknown' }],
    [source, source],
  ]) {
    expect(validate({ ...frame, transfer: { ...transfer, readGrants } })).toBe(false)
  }
  expect(
    validate({
      ...frame,
      transfer: { ...transfer, writeGrant: { ...transfer.writeGrant, contentType: 'image/gif' } },
    }),
  ).toBe(false)
  expect(request(frame)).toBe(false)
  expect(validate(timestamp)).toBe(false)
})

test('精确时间点、JPEG/PNG 输出规则与尺寸校验', () => {
  const inputs = v2.paths['/v2/media/frame-jobs']!.post!.requestBody!.content['application/json'].examples
  const frame = inputs.timestamp!.value as Record<string, unknown>
  const validate = ajv.compile(v2.components.schemas.FrameRequest!)
  const selection = frame.selection as { strategy: string; point?: object }
  const point = { pts: 4167, timeBaseNumerator: 1, timeBaseDenominator: 100000 }
  expect(selection.point).toEqual(point)
  for (const invalid of [
    { pts: -1 },
    { pts: 1.1 },
    { timeBaseNumerator: 0 },
    { timeBaseDenominator: -1 },
    { timeBaseDenominator: 0 },
    { pts: 2 ** 53 },
  ]) {
    expect(
      validate({ ...frame, selection: { strategy: 'timestamp', point: { ...point, ...invalid } } }),
    ).toBe(false)
  }
  expect(validate({ ...inputs.tailPngJm!.value })).toBe(true)
  expect(validate({ ...inputs.headPngIc!.value })).toBe(true)
  expect(
    validate({
      ...frame,
      output: { format: 'jpeg', sizing: { mode: 'box', maxWidth: 800, maxHeight: 600 } },
    }),
  ).toBe(true)
  expect(validate({ ...frame, output: { format: 'jpeg', sizing: { mode: 'source' } } })).toBe(true)
  const png = inputs.tailPngJm!.value as Record<string, unknown>
  expect(validate({ ...png, output: { format: 'png', sizing: { mode: 'source' }, quality: 80 } })).toBe(false)
  expect(
    validate({
      ...png,
      output: { format: 'png', sizing: { mode: 'box', maxWidth: 3000, maxHeight: 3000 } },
    }),
  ).toBe(true)
})

test('结果回执校验实际 PTS、版本、字节尺寸与用量关联', () => {
  const point = { pts: 4167, timeBaseNumerator: 1, timeBaseDenominator: 100000 }
  const result = v2.paths['/v2/executions/{id}']!.get!.responses['200']!.content['application/json'].examples
    .succeeded!.value as { output: Record<string, unknown> }
  const valid = ajv.compile(v2.components.schemas.Execution!)
  expect(valid({ ...result, output: { ...result.output, actual: { ...point, pts: -1 } } })).toBe(true)
  expect(valid({ ...result, usageId: undefined })).toBe(false)
  for (const invalid of [
    { actual: undefined },
    { objectVersion: '' },
    { sourceObjectVersion: '' },
    { width: 8193 },
    { height: 8193 },
    { height: undefined },
    { contentType: 'image/gif' },
  ])
    expect(valid({ ...result, output: { ...result.output, ...invalid } })).toBe(false)
  expect(
    valid({ ...result, output: { ...result.output, contentType: 'image/png', width: 1920, height: 1080 } }),
  ).toBe(true)
})

test('探测、续签、用量与限流响应均可校验', () => {
  const probe = v2.paths['/v2/media/probe']!.post!
  const probeRequest = ajv.compile(v2.components.schemas.ProbeRequest!)
  const probeValue = probe.requestBody!.content['application/json'].examples.probe!.value
  expect(probeRequest(probeValue)).toBe(true)
  expect(
    probeRequest({ ...probeValue, source: { ...(probeValue as { source: object }).source, role: 'other' } }),
  ).toBe(false)
  const renew = v2.paths['/v2/executions/{id}/renew']!.post!
  const renewRequest = ajv.compile(v2.components.schemas.RenewRequest!)
  expect(renewRequest(renew.requestBody!.content['application/json'].examples.renew!.value)).toBe(true)
  const usage = v2.paths['/v2/usage/{usageId}']!.get!.responses['200']!.content['application/json'].examples
  const usageValid = ajv.compile(v2.components.schemas.Usage!)
  for (const state of ['reserved', 'settled', 'released']) expect(usageValid(usage[state]!.value)).toBe(true)
  expect(usageValid({ ...usage.reserved!.value, quantity: -1 })).toBe(false)
  expect(v2.paths['/v2/media/frame-jobs']!.post!.responses['429']).toBeDefined()
})
