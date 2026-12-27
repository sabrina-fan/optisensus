import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  NON_BILLED_GATEWAY_ENTRYPOINTS,
  PAID_GATEWAY_ENTRYPOINTS,
  patternViolations,
} from '../migration/patterns.mts'

const entry = 'modules/cy-studio/book/api/index.mts'
const newFeature = 'apps/api/src/new-feature.ts'

function names(file: string, code: string): string[] {
  return patternViolations(file, code).map((item) => item.rule.name)
}

test('模型直连和公开入口泄漏按语法检查，注释和内部网关不误报', () => {
  for (const call of [
    "fetch('https://dashscope.aliyuncs.com/api/v1')",
    "axios.post('https://ark.cn-beijing.volces.com/api/v3')",
    "new WebSocket('wss://openspeech.bytedance.com/api/v3')",
  ]) {
    expect(names(entry, call)).toContain('model-endpoint')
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

test('新增付费网关调用必须经统一预算包装层，不允许 legacy 绕过', () => {
  expect(
    names(
      newFeature,
      'const client = new ModelGatewayClient(base, token)\nawait client.submitInvocation(caller, input, trace)',
    ),
  ).toContain('paid-gateway-bypass')
  expect(patternViolations(newFeature, 'const client = new SpeechGatewayClient(base, token)')).toEqual([
    { from: newFeature, line: 1, rule: { name: 'paid-gateway-bypass', severity: 'error' } },
  ])
  expect(
    names(newFeature, "import { ModelGatewayClient } from './model-gateway.client.js'\nexport const x = 1"),
  ).toContain('paid-gateway-bypass')
  expect(names(newFeature, 'const api = gateway.externalLedgerModelApi(scope, userId)')).toContain(
    'paid-gateway-bypass',
  )
  expect(
    names('apps/api/src/jm-access.ts', 'const api = gateway.externalLedgerModelApi(scope, userId)'),
  ).toEqual([])
  expect(
    names(
      'apps/api/src/edit-revision-model.service.ts',
      "import type { ModelGatewayCaller } from './model-gateway.client.js'\nexport const x = 1",
    ),
  ).toEqual([])
  expect(names(newFeature, '// new ModelGatewayClient(base, token)\nconst x = 1')).toEqual([])
})

test('付费网关检查覆盖转出、动态取用、别名和特殊账本引用，不拦截源码说明与纯类型', () => {
  for (const operation of [
    "export { ModelGatewayClient as Client } from './model-gateway.client.js'",
    "export * from './speech-gateway.client.ts'",
    "import Client, { type T } from './speech-gateway.client.js'",
    "const client = await import('./model-gateway.client.js')",
    "const speech = require('./speech-gateway.client')",
    'const call = gateway?.externalLedgerModelApi',
    "const call = gateway['externalLedgerModelApi']",
    'const { externalLedgerModelApi: call } = gateway',
    'const { externalLedgerModelApi } = gateway',
  ]) {
    expect(patternViolations(newFeature, '// 普通模块\n' + operation), operation).toEqual([
      { from: newFeature, line: 2, rule: { name: 'paid-gateway-bypass', severity: 'error' } },
    ])
  }
  for (const description of [
    '// gateway.externalLedgerModelApi(scope, user)',
    "const example = 'gateway.externalLedgerModelApi(scope, user)'",
    "export type { ModelGatewayCaller } from './model-gateway.client.js'",
    "export { type ModelGatewayCaller } from './model-gateway.client.js'",
    "type Caller = import('./model-gateway.client.js').ModelGatewayCaller",
    "import { type ModelGatewayCaller } from './model-gateway.client.js'",
    "const method = other['forModel']",
  ]) {
    expect(patternViolations(newFeature, description), description).toEqual([])
  }
})

test('白名单仅保留平台适配层，付费入口清单无 legacy 且非计费入口单列', () => {
  const whitelist = new Set([
    'apps/api/src/model-gateway.service.ts',
    'apps/api/src/speech-gateway.service.ts',
    'apps/api/src/platform-gateway.service.ts',
  ])
  expect(names('apps/api/src/model-gateway.service.ts', 'new ModelGatewayClient(base, token)')).toEqual([])
  expect(names('apps/api/src/platform-gateway.service.ts', 'new SpeechGatewayClient(base, token)')).toEqual(
    [],
  )
  const files = PAID_GATEWAY_ENTRYPOINTS.map((item) => item.file)
  expect(new Set(files).size).toBe(files.length)
  expect(
    PAID_GATEWAY_ENTRYPOINTS.filter((item) => item.status !== 'covered' && item.status !== 'indirect'),
  ).toEqual([])
  for (const item of PAID_GATEWAY_ENTRYPOINTS) {
    expect(existsSync(item.file), item.file).toBe(true)
    expect(item.entrypoints.length, item.file).toBeGreaterThan(0)
    expect(item.note.length, item.file).toBeGreaterThan(0)
    const source = readFileSync(item.file, 'utf8')
    if (item.status === 'covered') {
      const indirect =
        source.includes('platformGateway()') &&
        /(?:externalLedgerModelApi|forSpeech|forModel)\s*\(/u.test(source)
      expect(
        source.match(/PlatformGatewayService|BudgetedCallService/u) !== null || indirect,
        item.file,
      ).toBe(true)
    } else {
      expect(source, item.file).toMatch(/ModelGatewayService/u)
    }
    if (!whitelist.has(item.file)) {
      expect(source, item.file).not.toMatch(
        /new\s+(?:[\w$]+\.)?(?:ModelGatewayClient|SpeechGatewayClient)\b/u,
      )
    }
  }
})

test('只读模型能力查询登记为 non-billed 且不产生供应商调用', () => {
  for (const item of NON_BILLED_GATEWAY_ENTRYPOINTS) {
    expect(existsSync(item.file), item.file).toBe(true)
    expect(item.status, item.file).toBe('non-billed')
    expect(item.entrypoints.length, item.file).toBeGreaterThan(0)
    expect(item.note.length, item.file).toBeGreaterThan(0)
    const source = readFileSync(item.file, 'utf8')
    expect(source, item.file).toMatch(/PlatformGatewayService/u)
    expect(source, item.file).not.toMatch(
      /new\s+(?:[\w$]+\.)?(?:ModelGatewayClient|SpeechGatewayClient)\b|submitInvocation|openStream|submitTranscription|submitAnalysis|submitSynthesis/u,
    )
  }
  expect(NON_BILLED_GATEWAY_ENTRYPOINTS.map((item) => item.file)).toEqual([
    'apps/api/src/model-selection.service.ts',
    'apps/api/src/canvas-assistant/generation-config.ts',
  ])
})
