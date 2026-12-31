import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { API } from 'typescript/unstable/sync'
import { test } from 'vitest'
import { generate } from './api-types.mts'
import type { Operation } from './business-api-coverage.mts'

type Report = {
  domains: string[]
  routes: { route: string; handler: string; reason?: string }[]
  operations: (Pick<Operation, 'client' | 'path' | 'reason'> & { handler?: string })[]
}
test('四域绑定可从挂载路由重建，并逐项列出未绑定边界', () => {
  const report = JSON.parse(
    execFileSync(process.execPath, ['tools/dev/api-types.mts', '--report'], {
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 4 * 1024 * 1024,
    }),
  ) as Report
  assert.deepEqual(report.domains, ['cy', 'ic', 'jm', 'shared'])
  assert(report.routes.some((r) => r.route === 'GET /health' && r.reason))
  assert(report.routes.some((r) => r.handler === 'ProjectGenerationController.capabilities'))
  assert(report.routes.some((r) => r.route.endsWith('/asset-catalog/:id/collect')))
  assert(report.operations.some((r) => r.path === '{grantUrl}' && r.reason))
  const count = report.domains.reduce(
    (n, d) =>
      n +
      (JSON.parse(readFileSync('apps/web/lib/business-api/coverage/' + d + '.json', 'utf8')) as unknown[])
        .length,
    0,
  )
  assert.equal(report.operations.length, count)
  for (const row of report.operations)
    assert(row.reason || report.routes.some((r) => !r.reason && r.handler === row.handler), row.client)
}, 65000)

const generated = resolve('apps/web/lib/business-api/generated/contracts.ts')
const original = readFileSync(generated, 'utf8')
function diagnostics(source: string, target = generated) {
  const api = new API({ fs: { readFile: (file) => (file === target ? source : undefined) } })
  try {
    const config = resolve('tools/dev/api-types.tsconfig.json')
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config)
    assert(project)
    return project.program
      .getSemanticDiagnostics(resolve('tools/dev/api-types-bindings.mts'))
      .map((d) => d.code)
  } finally {
    api.close()
  }
}

test('真实客户端入参与结果通过编译', () => {
  assert.deepEqual(diagnostics(original), [])
}, 30000)

// 只替换编译器虚拟文件，不写后端、登记或已提交产物。
function mutate(path: string, before: string, after: string) {
  const file = resolve('apps/api/src', path)
  const text = readFileSync(file, 'utf8')
  const modified = text.replace(before, after)
  assert.notEqual(modified, text)
  return generate({ fs: { readFile: (name) => (name === file ? modified : undefined) } })
}
test.each([
  ['IC 删除回执丢失版本', 'prompts/types.ts', "version: number\n  status: 'deleted'", "status: 'deleted'"],
  ['CY 字幕 ID 改成必填', 'manuscript/types.ts', 'id?: string', 'id: string'],
  ['JM 授权布尔类型破坏', 'jm/composition-policy.ts', 'licenseAuthorized: true', 'licenseAuthorized: number'],
  [
    'Shared 设置请求字段改名',
    'access-policy.ts',
    "parseWorkspaceSettingsBody(body: unknown): ParsedValue<string> {\n  const parsed = exactRecord(body, ['name'])",
    "parseWorkspaceSettingsBody(body: unknown): ParsedValue<string> {\n  const parsed = exactRecord(body, ['label'])",
  ],
])(
  '%s 时重新生成并编译拒绝',
  (_, path, before, after) => {
    const changed = mutate(path, before, after)
    assert(diagnostics(changed.source).includes(2344))
  },
  30000,
)

test('撤下挂载后，保留控制器源码也不能签出契约', () => {
  assert.throws(
    () => mutate('app-controller-registration.ts', '  ManuscriptController,', ''),
    /登记与实际挂载不匹配/u,
  )
}, 30000)

test('共享客户端删掉已消费的回执字段时编译拒绝', () => {
  const file = resolve('apps/web/lib/prompt-library-client.ts')
  const changed = readFileSync(file, 'utf8').replace(
    'Promise<{ id: string; version: number }>',
    'Promise<{ id: string }>',
  )
  assert(diagnostics(changed, file).includes(2344))
}, 30000)
