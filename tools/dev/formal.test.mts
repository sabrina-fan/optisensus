import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import * as fc from 'fast-check'
import { createActor } from 'xstate'
import { execution } from './execution.machine.mts'
import { samplingEvents } from './formal-sampling.mts'
import { catalog, gate, type Row } from '../migration/contracts.mts'

type RefObject = { readonly $ref: string }
type ExampleValue = {
  readonly status?: string
  readonly contractVersion?: string
  readonly operation?: string
  readonly output?: { readonly format?: string }
}
type MediaContent = {
  readonly schema: RefObject
  readonly examples?: Record<string, { readonly value: ExampleValue }>
}
type ResponseObject = {
  readonly $ref?: string
  readonly content?: Record<string, MediaContent>
}
type OperationObject = {
  readonly requestBody?: { readonly content: Record<string, MediaContent | undefined> }
  readonly responses: Record<string, ResponseObject | undefined>
}
type SchemaObject = {
  readonly $ref?: string
  readonly required?: readonly string[]
  readonly properties?: Record<string, SchemaObject | boolean>
  readonly oneOf?: readonly SchemaObject[]
  readonly enum?: readonly string[]
  readonly const?: string
}
type OpenApiDocument = {
  readonly info: { readonly version: string }
  readonly components: {
    readonly schemas: Record<string, SchemaObject | undefined>
    readonly responses: Record<string, ResponseObject | undefined>
  }
  readonly paths: Record<string, { readonly get?: OperationObject; readonly post?: OperationObject }>
}

function readJsonDocument(path: string): OpenApiDocument {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  return raw as OpenApiDocument
}

function schemaProperty(schema: SchemaObject, name: string): SchemaObject {
  const property = schema.properties?.[name]
  if (!property || typeof property === 'boolean') throw new Error(`缺少 ${name} schema`)
  return property
}

function requiredSchema(doc: OpenApiDocument, name: string): SchemaObject {
  const schema = doc.components.schemas[name]
  if (!schema) throw new Error(`缺少 ${name} schema`)
  return schema
}

function requiredOperation(doc: OpenApiDocument, path: string, method: 'get' | 'post'): OperationObject {
  const operation = doc.paths[path]?.[method]
  if (!operation) throw new Error(`缺少 ${method.toUpperCase()} ${path}`)
  return operation
}

function requiredMedia(operation: OperationObject): MediaContent {
  const media = operation.requestBody?.content['application/json']
  if (!media) throw new Error('缺少 application/json 请求体')
  return media
}

function requiredResponse(operation: OperationObject, status: number): ResponseObject {
  const response = operation.responses[status]
  if (!response) throw new Error(`缺少 ${status} 响应`)
  return response
}

function requiredMediaResponse(operation: OperationObject, status: number): MediaContent {
  const content = requiredResponse(operation, status).content?.['application/json']
  if (!content) throw new Error(`缺少 ${status} JSON 响应体`)
  return content
}

function requiredNamedJsonResponse(doc: OpenApiDocument, name: string): MediaContent {
  const content = doc.components.responses[name]?.content?.['application/json']
  if (!content) throw new Error(`缺少 ${name} JSON 响应体`)
  return content
}

function responseReference(response: ResponseObject | undefined): string | undefined {
  return response?.$ref
}

function sortedSchemaEnum(schema: SchemaObject, name: string): readonly string[] | undefined {
  return schemaProperty(schema, name).enum?.toSorted()
}

function assertCancelledExecutionBranch(schema: SchemaObject): void {
  const cancelled = schema.oneOf?.find((branch) =>
    schemaProperty(branch, 'status').enum?.includes('cancelled'),
  )
  if (!cancelled) throw new Error('缺少已取消执行分支')
  expect(cancelled.properties?.output).toBe(false)
}

function assertExecutionExamples(content: MediaContent): void {
  const examples = content.examples
  if (!examples) throw new Error('缺少 Execution 示例')
  for (const [status, events] of Object.entries(samplingEvents)) {
    const actor = createActor(execution).start()
    for (const type of events) actor.send({ type })
    expect(examples[status]?.value.status).toBe(status)
    expect(actor.getSnapshot().value).toBe(status)
    actor.stop()
  }
}

test('严格验收须非空且全部匹配，选定编号只核对该编号', async () => {
  const [first, second] = catalog()
  if (!first || !second) throw new Error('缺少样例编号')
  const rows = fc.array(
    fc.record({
      task: fc.constantFrom(first, second),
      pending: fc.boolean(),
      count: fc.integer({ min: 0, max: 5 }),
      state: fc.constantFrom('matched', 'pending', 'empty', 'drift', 'waiting', 'failed'),
    }),
    { maxLength: 20 },
  )
  await fc.assert(
    fc.property(rows, fc.constantFrom(undefined, first.id, second.id, 'missing'), (entries, id) => {
      const input: Row[] = entries.map(({ task, ...sample }) => ({ ...task, ...sample, source: undefined }))
      const relevant = input.filter((row) => id === undefined || row.id === id)
      const verify = () => gate(input, id)
      if (
        relevant.length &&
        relevant.every((row) => !row.pending && row.count > 0 && row.state === 'matched')
      )
        expect(verify).not.toThrow()
      else expect(verify).toThrow(/样例对照未通过|未找到编号/)
    }),
    { seed: 37003, numRuns: 300 },
  )
})

test('历史回放或待定项不能借其他编号的有效样例放行', () => {
  const [first, second] = catalog()
  if (!first || !second) throw new Error('缺少样例编号')
  const valid = { ...first, state: 'matched', count: 1, pending: false, source: undefined }
  const historical = { ...valid, id: second.id, count: 0, replayCount: 1 }
  const pending = { ...historical, pending: true, count: 1 }
  for (const blocked of [pending, historical]) {
    const rows = [valid, blocked]
    expect(() => gate(rows, first.id)).not.toThrow()
    expect(() => gate(rows, second.id)).toThrow(/样例对照未通过/)
    expect(() => gate(rows)).toThrow(/样例对照未通过/)
  }
})

test('MP-003 0.3.1 采样提交、同键查单和帧包输出受版本与摘要约束', () => {
  const bytes = readFileSync('contracts/mp-003-v3.1/openapi.json')
  const raw: unknown = JSON.parse(bytes.toString())
  const doc = raw as OpenApiDocument
  const pin = JSON.parse(readFileSync('contracts/mp-003-v3.1/pin.json', 'utf8')) as {
    version: string
    sha256: string
  }
  expect(pin).toEqual({ version: '0.3.1', sha256: createHash('sha256').update(bytes).digest('hex') })
  expect(doc.info.version).toBe(pin.version)
  const submit = requiredOperation(doc, '/v3/media/jobs', 'post')
  const request = requiredMedia(submit)
  expect(request.schema.$ref).toBe('#/components/schemas/JobRequest')
  expect(requiredSchema(doc, 'JobRequest').oneOf).toContainEqual({
    $ref: '#/components/schemas/FrameSampleJob',
  })
  const sample = request.examples?.frameSample?.value
  if (!sample) throw new Error('缺少 frameSample 示例')
  expect(sample).toMatchObject({
    contractVersion: pin.version,
    operation: 'media.frame-sample',
    output: { format: 'frame-bundle' },
  })
  for (const name of ['FrameSampleJob', 'Lookup']) {
    const schema = requiredSchema(doc, name)
    expect(schema.required).toEqual(
      expect.arrayContaining(['contractVersion', 'operation', 'idempotencyKey']),
    )
    expect(schemaProperty(schema, 'contractVersion').const).toBe(pin.version)
  }
  const frameSampleJob = requiredSchema(doc, 'FrameSampleJob')
  const lookupSchema = requiredSchema(doc, 'Lookup')
  expect(schemaProperty(frameSampleJob, 'operation').const).toBe(sample.operation)
  expect(schemaProperty(lookupSchema, 'operation').enum).toContain(sample.operation)
  expect(schemaProperty(frameSampleJob, 'output').$ref).toBe('#/components/schemas/FrameSampleOutput')
  expect(schemaProperty(requiredSchema(doc, 'FrameSampleOutput'), 'format').const).toBe(sample.output?.format)
  const formats = requiredSchema(doc, 'MediaOutput').oneOf?.map(
    (output) => schemaProperty(output, 'format').const,
  )
  expect(formats).toContain('frame-bundle')
})

test('MP-003 0.3.2 时间裁剪按原键查单，续签不换版本，用量关联原执行', () => {
  const path = 'contracts/mp-003-v3.2'
  const bytes = readFileSync(path + '/openapi.json')
  expect(JSON.parse(readFileSync(path + '/pin.json', 'utf8'))).toEqual({
    version: '0.3.2',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })
  const doc = readJsonDocument(path + '/openapi.json')
  expect(doc.info.version).toBe('0.3.2')
  const body = requiredMedia(requiredOperation(doc, '/v3/media/jobs', 'post'))
  expect(body.schema.$ref).toBe('#/components/schemas/JobRequest')
  expect(requiredSchema(doc, 'JobRequest').oneOf).toContainEqual({ $ref: '#/components/schemas/TrimJob' })
  const job = requiredSchema(doc, 'TrimJob')
  expect(schemaProperty(job, 'operation').const).toBe('media.trim')
  expect(schemaProperty(job, 'transfer').$ref).toBe('#/components/schemas/TransferSingle')
  expect(schemaProperty(job, 'output').$ref).toBe('#/components/schemas/TrimOutput')
  const output = requiredSchema(doc, 'TrimOutput')
  expect(output.required?.toSorted()).toEqual(['endMs', 'format', 'startMs'])
  expect(sortedSchemaEnum(output, 'format')).toEqual(['mp4', 'wav'])
  for (const [example, format] of [
    ['trimMp4', 'mp4'],
    ['trimWav', 'wav'],
  ] as const) {
    expect(body.examples?.[example]?.value).toMatchObject({
      operation: 'media.trim',
      contractVersion: doc.info.version,
      output: { format, startMs: 500, endMs: 1500 },
    })
  }
  const lookup = requiredSchema(doc, 'Lookup')
  expect(schemaProperty(lookup, 'operation').enum).toContain('media.trim')
  for (const schema of [job, lookup]) {
    expect(schema.required).toEqual(expect.arrayContaining(['operation', 'idempotencyKey']))
  }
  const renewal = requiredOperation(doc, '/v3/executions/{id}/renew', 'post')
  expect(requiredMedia(renewal).schema.$ref).toBe('#/components/schemas/RenewRequest')
  for (const schema of [job, lookup, requiredSchema(doc, 'RenewRequest')]) {
    expect(schema.required).toEqual(expect.arrayContaining(['contractVersion', 'context']))
    expect(schemaProperty(schema, 'contractVersion').const).toBe(doc.info.version)
  }
  expect(requiredSchema(doc, 'Usage').required).toEqual(
    expect.arrayContaining(['executionId', 'usageId', 'assetVersionId', 'quantity', 'state']),
  )
})

test.each(['0.3.1', '0.3.2'])('MP-003 %s 受理与取消回执保持待核，最终状态来自执行查询', (version) => {
  const doc = readJsonDocument('contracts/mp-003-v' + version.slice(2) + '/openapi.json')
  const lookup = requiredOperation(doc, '/v3/executions/lookup', 'post')
  expect(requiredMedia(lookup).schema.$ref).toBe('#/components/schemas/Lookup')
  expect(lookup.responses[204]).toBeDefined()
  expect(responseReference(lookup.responses[404])).toBe('#/components/responses/Status404')
  expect(responseReference(lookup.responses[503])).toBe('#/components/responses/Status503')
  const renew = requiredOperation(doc, '/v3/executions/{id}/renew', 'post')
  const usage = requiredOperation(doc, '/v3/usage/{usageId}', 'get')
  expect(requiredMediaResponse(renew, 200).schema.$ref).toBe('#/components/schemas/Renewed')
  expect(requiredMediaResponse(usage, 200).schema.$ref).toBe('#/components/schemas/Usage')
  const executionSchema = requiredSchema(doc, 'Execution')
  expect(executionSchema.required).toEqual(expect.arrayContaining(['executionId', 'status', 'usageId']))
  expect(requiredResponse(requiredOperation(doc, '/v3/media/jobs', 'post'), 202).$ref).toBe(
    '#/components/responses/Status202',
  )
  expect(requiredResponse(requiredOperation(doc, '/v3/executions/{id}/cancel', 'post'), 202).$ref).toBe(
    '#/components/responses/CancelRequested',
  )
  for (const name of ['Status202', 'CancelRequested']) {
    expect(requiredNamedJsonResponse(doc, name).schema.$ref).toBe('#/components/schemas/Accepted')
  }
  for (const route of [lookup, requiredOperation(doc, '/v3/executions/{id}', 'get')]) {
    expect(responseReference(route.responses[200])).toBe('#/components/responses/Status200')
  }
  const result = requiredNamedJsonResponse(doc, 'Status200')
  expect(result.schema.$ref).toBe('#/components/schemas/Execution')
  assertCancelledExecutionBranch(executionSchema)
  expect(sortedSchemaEnum(executionSchema, 'status')).toEqual(Object.keys(execution.states).sort())
  expect(Object.keys(samplingEvents).sort()).toEqual(Object.keys(execution.states).sort())
  assertExecutionExamples(result)
})

test('MP-003 合成执行器只允许契约状态，终态忽略迟到消息', async () => {
  const states: string[] = JSON.parse(readFileSync('contracts/mp-003/openapi.json', 'utf8')).components
    .schemas.Execution.properties.status.enum
  const v3States: string[] = JSON.parse(readFileSync('contracts/mp-003-v3/openapi.json', 'utf8')).components
    .schemas.Execution.properties.status.enum
  expect(Object.keys(execution.states).sort()).toEqual(states.toSorted())
  expect(v3States.toSorted()).toEqual(states.toSorted())
  await fc.assert(
    fc.property(
      fc.array(fc.constantFrom('start', 'cancel', 'complete', 'fail', 'duplicate'), { maxLength: 20 }),
      (events) => {
        const actor = createActor(execution).start()
        let expected = 'queued'
        for (const type of events) {
          actor.send({ type })
          if (expected === 'queued' && type === 'start') expected = 'running'
          else if (['queued', 'running'].includes(expected) && type === 'cancel') expected = 'cancelled'
          else if (expected === 'running' && type === 'complete') expected = 'succeeded'
          else if (expected === 'running' && type === 'fail') expected = 'failed'
          expect(actor.getSnapshot().value).toBe(expected)
        }
        actor.stop()
      },
    ),
    { seed: 37004, numRuns: 250 },
  )
})
