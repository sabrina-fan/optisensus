import { expect, test } from 'vitest'
import { fixture, versions } from './contract-fixture.mts'

for (const version of versions) {
  const { compileNamed, doc, prefix, requests } = fixture(version)
  const request = compileNamed('InvocationRequest')
  const submit = doc.paths[prefix + '/invocations']!.post!
  const body = submit.requestBody!.content['application/json'].examples.submit!.value as Record<
    string,
    unknown
  >

  test.each(requests)(`MP-005 ${version} %s 调用可携带报价版本，保留模型版本限制`, (contractVersion) => {
    const base = { ...body, contractVersion }
    expect(request(base)).toBe(true)
    for (const expectedPriceVersion of ['v', '报价 v2', 'a'.repeat(128), 'a\nb', '😀'.repeat(64)]) {
      expect(request({ ...base, expectedPriceVersion }), expectedPriceVersion).toBe(true)
    }
    for (const expectedPriceVersion of [
      '',
      ' ',
      ' v',
      'v\n',
      '\u00a0v',
      'v\ufeff',
      'a\0b',
      'a'.repeat(129),
      '😀'.repeat(64) + 'a',
      1,
      null,
    ]) {
      expect(request({ ...base, expectedPriceVersion }), JSON.stringify(expectedPriceVersion)).toBe(false)
    }
    const expectedModel = { modelId: 'model', configVersion: 1 }
    expect(request({ ...base, expectedPriceVersion: 'v', expectedModel })).toBe(contractVersion !== '0.6.0')
  })

  test(`MP-005 ${version} 报价版本按 UTF-16 码元限制长度，覆盖每种补充平面字符数量`, () => {
    for (let count = 1; count <= 64; count++) {
      const version = 'v'.repeat(128 - count * 2) + '😀'.repeat(count)
      expect(request({ ...body, expectedPriceVersion: version })).toBe(true)
      expect(request({ ...body, expectedPriceVersion: version + 'v' })).toBe(false)
    }
  })
}
