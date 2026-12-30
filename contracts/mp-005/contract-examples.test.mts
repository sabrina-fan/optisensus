import SwaggerParser from '@apidevtools/swagger-parser'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { fixture, versions } from './contract-fixture.mts'

for (const version of versions) {
  const { ajv, compileBody, doc, file, prefix, directory } = fixture(version)
  test(`MP-005 ${version} OpenAPI 文档结构合法`, async () => {
    expect(doc.info.version).toBe(version)
    for (const path of Object.keys(doc.paths)) {
      expect(path.startsWith(prefix + '/')).toBe(true)
      if (version === '0.8.0') expect(path).not.toContain('/v0.9/')
    }
    await SwaggerParser.validate(file, { resolve: { external: false } })
  })

  test(`MP-005 ${version} 消费端契约与固定的版本和文件摘要一致`, () => {
    expect(JSON.parse(readFileSync(directory + '/pin.json', 'utf8'))).toEqual({
      version: doc.info.version,
      sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
    })
  })

  function hasMediaTool(value: object): boolean {
    return 'input' in value && !!value.input && typeof value.input === 'object' && 'mediaTool' in value.input
  }

  for (const [path, methods] of Object.entries(doc.paths)) {
    // 新增的三个计费路径与 MP-COST 共用契约，独立核对完整操作及计价结构。
    if (path.startsWith('/v1/models/v0.9/cost/')) {
      test(path + ' 对齐计费契约与响应版本', () => {
        const cost = JSON.parse(readFileSync('contracts/mp-cost/openapi.json', 'utf8')) as typeof doc
        expect(methods).toEqual(cost.paths[path.replace('/v0.9/', '/')])
        for (const [name, schema] of Object.entries(cost.components.schemas)) {
          if (name === 'UsageCost') continue
          if (name === 'QuoteRequest') {
            expect(doc.components.schemas[name]).toEqual({ $ref: '#/components/schemas/InvocationRequest' })
          } else {
            const expected = JSON.parse(JSON.stringify(schema).replaceAll('"0.8.0"', '"0.9.0"')) as object
            expect(doc.components.schemas[name]).toEqual(expected)
          }
        }
      })
      continue
    }
    for (const [method, op] of Object.entries(methods)) {
      test(`${method.toUpperCase()} ${path} 的所有请求与响应样例符合契约`, () => {
        const bodies = Object.values(op.responses)
        if (op.requestBody) bodies.push(op.requestBody)
        for (const body of bodies) {
          const media = body.content['application/json']
          if (media === undefined) continue
          const { schema, examples } = media
          const validate = compileBody(schema)
          expect(Object.keys(examples).length).toBeGreaterThan(0)
          for (const example of Object.values(examples)) {
            expect(validate(example.value), ajv.errorsText(validate.errors)).toBe(true)
            if ('contractVersion' in example.value) {
              expect(example.value.contractVersion).toBe(version)
              const accepts = (contractVersion: string) => validate({ ...example.value, contractVersion })
              const mediaTool = hasMediaTool(example.value)
              if (version === '0.9.0') expect(accepts('0.8.0')).toBe(body === op.requestBody)
              else expect(accepts('0.9.0')).toBe(false)
              expect(accepts('0.7.0')).toBe(body === op.requestBody && !mediaTool)
              expect(accepts('0.6.0')).toBe(
                body === op.requestBody && !mediaTool && !('expectedModel' in example.value),
              )
              expect(accepts('0.5.0')).toBe(false)
              expect(accepts('99.0.0')).toBe(false)
            }
          }
        }
      })
    }
  }
}
