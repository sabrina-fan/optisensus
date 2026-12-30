import { expect, test } from 'vitest'
import { fixture, versions } from './contract-fixture.mts'

for (const version of versions) {
  const { compileNamed, doc, prefix } = fixture(version)
  const generationInputSchema = compileNamed('GenerationInput')
  const generationConfigSchema = compileNamed('GenerationConfig')
  const generationOutputSchema = compileNamed('GenerationOutput')
  const invocationSchema = compileNamed('InvocationView')

  const generationSubmit = doc.paths[prefix + '/invocations']!.post!.requestBody!.content['application/json']
    .examples.submitGeneration!.value as { input: { generation: Record<string, unknown> } }
  const generationInput = generationSubmit.input.generation
  const reference = (generationInput.references as Record<string, unknown>[])[0]!

  test(`MP-005 ${version} 生成请求校验分辨率档位与真人授权素材引用形态`, () => {
    expect(generationInputSchema({ ...generationInput, resolution: '720p' })).toBe(true)
    expect(generationInputSchema({ ...generationInput, resolution: '480p' })).toBe(true)
    expect(generationInputSchema({ ...generationInput, aspectRatio: 'adaptive' })).toBe(true)
    for (const resolution of ['0p', '720', '720px', '1080P', '']) {
      expect(generationInputSchema({ ...generationInput, resolution })).toBe(false)
    }
    for (const aspectRatio of ['adaptive-x', 'ADAPTIVE', '16x9', '0:1']) {
      expect(generationInputSchema({ ...generationInput, aspectRatio })).toBe(false)
    }
    const authorized = { ...reference, realPerson: true, assetUri: 'asset://seedance-segment-01' }
    expect(generationInputSchema({ ...generationInput, references: [authorized] })).toBe(true)
    expect(
      generationInputSchema({ ...generationInput, references: [{ ...reference, realPerson: false }] }),
    ).toBe(true)
    for (const invalid of [
      { ...reference, realPerson: 'yes' },
      { ...reference, assetUri: 'https://example.invalid/seedance' },
      { ...reference, assetUri: 'asset://seedance/seg-01' },
      { ...reference, assetUri: 'asset://' },
      { ...reference, extra: true },
    ]) {
      expect(generationInputSchema({ ...generationInput, references: [invalid] })).toBe(false)
    }
  })

  test(`MP-005 ${version} 生成配置校验分辨率档位列表与去重上限`, () => {
    expect(generationConfigSchema({ kinds: ['video'], resolutions: ['480p', '720p'] })).toBe(true)
    expect(generationConfigSchema({ kinds: ['video'], resolutions: ['1080p'] })).toBe(true)
    expect(generationConfigSchema({ kinds: ['video'], aspectRatios: ['adaptive', '9:16'] })).toBe(true)
    for (const resolutions of [
      ['0p'],
      ['720p', '720p'],
      ['720'],
      ['720P'],
      Array.from({ length: 17 }, (_, index) => `${index + 1}p`),
      '720p',
    ]) {
      expect(generationConfigSchema({ kinds: ['video'], resolutions })).toBe(false)
    }
    for (const aspectRatios of [['adaptive-x'], ['ADAPTIVE'], ['adaptive', 'adaptive']]) {
      expect(generationConfigSchema({ kinds: ['video'], aspectRatios })).toBe(false)
    }
  })

  test(`MP-005 ${version} 按幂等键查询调用记录路径与样例固定为 GET 且不提交新任务`, () => {
    const lookup = doc.paths[prefix + '/invocations/lookup']!.get!
    expect(lookup.operationId).toBe('lookupModelInvocation')
    expect(lookup.parameters).toEqual([
      {
        name: 'idempotencyKey',
        in: 'query',
        required: true,
        schema: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' },
      },
      {
        in: 'header',
        name: 'X-MP005-Usage',
        required: false,
        description: '显式请求可选的 usage.textDetails。省略时使用原响应。',
        schema: { type: 'string', const: 'token-detail-v1' },
      },
    ])
    const found = lookup.responses['200']!.content['application/json'].examples.generationSucceeded!
      .value as {
      invocation: Record<string, unknown>
    }
    expect(invocationSchema(found.invocation)).toBe(true)
    expect(generationOutputSchema(found.invocation.output)).toBe(true)
    expect(found.invocation).toMatchObject({ purpose: 'media.generate', status: 'succeeded' })
    expect(lookup.responses.default!.content['application/json'].examples.notFound!.value).toMatchObject({
      code: 'MODEL_INVOCATION_NOT_FOUND',
    })
  })
}
