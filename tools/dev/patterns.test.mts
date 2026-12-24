import { expect, test } from 'vitest'
import { patternViolations } from '../migration/patterns.mts'
const entry = 'modules/cy-studio/book/api/index.mts'
test('模型直连和公开入口泄漏按语法检查，注释和内部网关不误报', () => {
  for (const call of [
    "fetch('https://dashscope.aliyuncs.com/api/v1')",
    "axios.post('https://ark.cn-beijing.volces.com/api/v3')",
    "new WebSocket('wss://openspeech.bytedance.com/api/v3')",
  ]) {
    expect(patternViolations(entry, call).map((v) => v.rule.name)).toContain('model-endpoint')
  }
  expect(
    patternViolations(entry, "// fetch('https://dashscope.aliyuncs.com/api')\nfetch('/gateway/model')"),
  ).toEqual([])
  expect(patternViolations(entry, "export * from './domain/private'")[0]?.rule.name).toBe('private-reexport')
  expect(patternViolations(entry, "export { db } from './infrastructure/db'")[0]?.rule.name).toBe(
    'private-reexport',
  )
  expect(patternViolations(entry, "export { Query } from '../contracts'")).toEqual([])
})
