import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { fixture } from './contract-fixture.mts'
const { compileBody, doc, prefix, directory } = fixture('0.9.0')
const legacy = fixture('0.8.0')
const legacySubmit = legacy.compileBody({
  allOf: [
    { $ref: '#/components/schemas/InvocationRequest' },
    {
      properties: { input: { properties: { generation: { $ref: '#/components/schemas/GenerationInput' } } } },
    },
  ],
})
const fixtures = JSON.parse(readFileSync(directory + '/video-controls.fixtures.json', 'utf8')) as {
  valid: Record<string, Record<string, unknown>>
  invalid: Record<string, Record<string, unknown>>
}
const submit = compileBody(
  doc.paths[prefix + '/invocations']!.post!.requestBody!.content['application/json'].schema,
)

test.each(['sourceDraft', 'shots', 'elements'])('MP-005 %s 只接受 0.9.0 的锁版视频请求', (key) => {
  const request = fixtures.valid[key]!
  expect(submit(request)).toBe(true)
  expect(legacySubmit(request)).toBe(false)
  expect(legacySubmit({ ...request, contractVersion: '0.8.0' })).toBe(false)
  expect(submit(fixtures.invalid[key])).toBe(false)
  const { expectedModel, ...unpinned } = request
  expect(expectedModel).toBeDefined()
  expect(submit(unpinned)).toBe(false)
  for (const contractVersion of ['0.6.0', '0.7.0', '0.8.0']) {
    expect(submit({ ...request, contractVersion })).toBe(false)
  }
})
