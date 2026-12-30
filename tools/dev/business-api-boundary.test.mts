import { readFileSync, realpathSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { violations } from './business-api-boundary.mts'

const entries = ['ic', 'cy', 'jm', 'shared', 'host', 'contract']

test.each([
  "import type { Node } from 'react'",
  "export * from 'react-dom/client'",
  "export { cookies } from 'next/headers'",
  "import('server-only')",
  "import fs = require('node:fs')",
  "require('./identity-proxy.ts')",
  "import('./api-base.ts')",
  "export * from './upload-limits.ts'",
  "export * from './business-api/contract.ts'",
  "export * from './business-api/host.ts'",
  "export * from './business-api/ic.ts'",
  "export * from './narration-api.ts'",
  "import('./canvas-archive-client.ts')",
  "new Worker(new URL('./jm-worker.ts', import.meta.url))",
  'import(moduleName)',
  'process.env.OPTISENSUS_SESSION_SECRET',
  "import.meta.env['SERVICE_TOKEN']",
  "const key = 'OPTISENSUS_SERVICE_JWT_PRIVATE_KEY'",
  'const key = `PLATFORM_MODEL_CREDENTIAL_KEY`',
  "'use server'\nexport async function action() {}",
])('CY 不能经公共模块引入 %s', (code) => {
  const files = new Map([
    ['lib/business-api/cy.ts', "import '../bridge.ts'"],
    ['lib/bridge.ts', code],
  ])
  expect(violations('cy', (file) => files.get(file) ?? '')).toHaveLength(1)
})

test('公共模块允许浏览器能力和循环依赖，忽略注释、字符串和未引用文件', () => {
  const files = new Map([
    ['lib/business-api/shared.ts', "export * from '../bridge.ts'"],
    [
      'lib/bridge.ts',
      `// import React from 'react'
      import { sha256 } from '@noble/hashes/sha2.js'
      import './proxy-body.ts'
      new Worker(new URL('./worker.ts', import.meta.url))
      fetch('/api/workbench', {credentials: 'include'})
      const example = "import('next/headers')"`,
    ],
    ['lib/proxy-body.ts', "import './bridge.ts'"],
    ['lib/worker.ts', 'postMessage(new Blob())'],
    ['lib/unreachable.ts', "import 'react'"],
  ])
  expect(violations('shared', (file) => files.get(file))).toEqual([])
})
test.each(entries)('SH-001 浏览器入口 %s 的可达依赖保持隔离', (domain) => {
  expect(
    violations(domain, (file) => {
      const path = resolve('apps/web', file)
      if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return undefined
      if (realpathSync.native(path) !== path) throw new Error('禁止路径别名绕过边界 ' + file)
      return readFileSync(path, 'utf8')
    }),
  ).toEqual([])
})

test.each([
  ['shared', "import '../editor-client.ts'"],
  ['host', "import '../narration-api.ts'"],
  ['contract', "import('./ic.ts')"],
  ['jm', "export * from '../ic-001/canvas.ts'"],
  ['ic', "export * from '../cy-assets.ts'"],
])('%s 不得越权引用 %s', (domain, code) => {
  const entry = 'lib/business-api/' + domain + '.ts'
  expect(violations(domain, (file) => (file === entry ? code : ''))).toHaveLength(1)
})

test('宿主引用已有 JM 会话时仍检查其下游工作台归属', () => {
  const files = new Map([
    ['lib/business-api/host.ts', "import { openNarrationSession } from '../narration-api.ts'"],
    ['lib/narration-api.ts', "export * from './editor-client.ts'"],
    ['lib/editor-client.ts', ''],
  ])
  expect(violations('host', (file) => files.get(file))).toEqual([
    'lib/business-api/host.ts → lib/narration-api.ts → lib/editor-client.ts',
  ])
})

test('类型重导出和动态导入不能间接引入页面', () => {
  const files = new Map([
    ['lib/business-api/cy.ts', "export type { Item } from '../bridge.js'"],
    ['lib/bridge.ts', "type Item = typeof import('./nested')"],
    ['lib/nested/index.ts', "export const load = () => import('../../app/page.tsx')"],
  ])
  expect(violations('cy', (file) => files.get(file))).toEqual([
    'lib/business-api/cy.ts → lib/bridge.ts → lib/nested/index.ts → app/page.tsx',
  ])
})
