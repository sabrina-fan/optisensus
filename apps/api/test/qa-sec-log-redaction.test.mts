import assert from 'node:assert/strict'
import { test } from 'node:test'

// API 以编译产物提供运行时模块（.js 相对导入）；测试前先构建 @optisensus/api。
const logModuleUrl = new URL('../dist/observability-log.js', import.meta.url).href
const { sanitizeLogString } = (await import(logModuleUrl)) as {
  sanitizeLogString: (value: string) => string
}

test('脱敏日志字符串移除 Bearer、JWT、签名查询、data URI 与 URL 凭据', () => {
  const jwtLike = 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJzeW50aGV0aWMifQ.c2lnbmF0dXJl'
  const signed =
    'https://cos.example.invalid/object/synthetic.png?signature=SIGNATURE-SYNTHETIC&expires=999999'
  const cases = [
    {
      input: 'Authorization: Bearer BEARER-SYNTHETIC-TOKEN',
      absent: ['BEARER-SYNTHETIC-TOKEN'],
      present: ['Bearer [REDACTED]'],
    },
    {
      input: `token=${jwtLike}`,
      absent: [jwtLike],
      present: ['[REDACTED_JWT]'],
    },
    {
      input: `material=${signed}`,
      absent: ['SIGNATURE-SYNTHETIC', 'expires=999999'],
      present: ['https://cos.example.invalid/object/synthetic.png'],
    },
    {
      input: 'cover=data:image/png;base64,iVBORw0KGgoSyntheticBytes',
      absent: ['iVBORw0KGgoSyntheticBytes'],
      present: ['[REDACTED_DATA]'],
    },
    {
      input: 'https://user:SECRET-PASSWORD@cos.example.invalid/path?token=SESSION-SYNTHETIC#frag',
      absent: ['SECRET-PASSWORD', 'SESSION-SYNTHETIC', 'frag'],
      present: ['https://cos.example.invalid/path'],
    },
  ]
  for (const item of cases) {
    const output = sanitizeLogString(item.input)
    for (const value of item.absent) assert.ok(!output.includes(value), `${item.input} 仍泄露 ${value}`)
    for (const value of item.present) assert.ok(output.includes(value), `${item.input} 应保留 ${value}`)
  }
  assert.equal(sanitizeLogString('普通合成日志-保留'), '普通合成日志-保留')
})
