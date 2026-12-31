import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { format } from 'oxfmt'
import { API, type APIOptions } from 'typescript/unstable/sync'
import { inventory } from './api-types-coverage.mts'
import { expanded } from './api-types-report.mts'
import { hash } from './api-types-emit.mts'
import { compile } from './api-types-compile.mts'
import { mounted } from './api-types-routes.mts'
import { contract } from './api-types-schema.mts'

const root = 'apps/web/lib/business-api'
const output = root + '/generated/contracts.ts'
// 只登记已核对解析后 DTO 与线上 JSON 语义的客户端。路径、方法和字段均从源码读取。
const bindings = new Map([
  ['ic.promptLibrary.deletePromptEntry', 'PromptController.deletePromptAlias'],
  ['cy.manuscript.fetchManuscriptState', 'ManuscriptController.getManuscript'],
  ['cy.manuscript.fetchManuscriptRevision', 'ManuscriptController.getRevision'],
  ['cy.manuscript.requestManuscriptAnalysis', 'ManuscriptController.analyze'],
  ['cy.manuscript.initializeManuscript', 'ManuscriptController.initManuscript'],
  ['cy.manuscript.saveManuscriptRevision', 'ManuscriptController.saveRevision'],
  ['jm.finals.composeFinalVersion', 'JmFinalCompositionController.composeFinalVideo'],
  ['jm.finals.fetchFinalCompositions', 'JmFinalCompositionController.listFinalCompositions'],
  ['jm.finals.issueFinalCompositionReadGrant', 'JmFinalCompositionController.issueFinalCompositionReadGrant'],
  ['shared.admin.updateAdminSettings', 'AdminConsoleController.updateSettings'],
  ['shared.admin.fetchAdminSettings', 'AdminConsoleController.getSettings'],
])

export function generate(options?: APIOptions) {
  const config = resolve('tools/dev/api-types.tsconfig.json')
  const virtual = JSON.stringify({
    extends: '../../tsconfig.json',
    include: ['api-types-bindings.mts', '../../apps/api/src/app.module.ts'],
  })
  const api = new API({
    ...options,
    fs: { ...options?.fs, readFile: (file) => (file === config ? virtual : options?.fs?.readFile?.(file)) },
  })
  try {
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config)
    assert(project)
    const routes = mounted(project)
    const operations = inventory(routes, bindings)
    const definitions = new Map<string, string>()
    const contracts = Array.from(bindings, ([client, handler]) => {
      const found = routes.filter((r) => r.handler === handler)
      assert(found.length === 1 && found[0], handler)
      const route = found[0]
      return (
        JSON.stringify(client) +
        ':{route:' +
        JSON.stringify(route.route) +
        '}&' +
        contract(project.checker, route, definitions)
      )
    })
    const expansion = expanded(project, routes, operations, { contracts, definitions })
    return {
      ...expansion,
      source:
        '// 由 node tools/dev/api-types.mts --write 生成。完整浏览器类型由 --emit 导出。\n// SHA-256 ' +
        hash(expansion.portable) +
        '\n// prettier-ignore\n' +
        expansion.portable +
        '\n',
    }
  } finally {
    api.close()
  }
}

if (import.meta.main) {
  const mode = process.argv[2] ?? '--check'
  assert(['--check', '--write', '--report', '--emit'].includes(mode))
  const result = generate()
  const { source, report } = result
  if (mode !== '--report') compile(result)
  const { code, errors } = await format(output, source, { printWidth: 110, semi: false, singleQuote: true })
  assert.deepEqual(errors, [])
  if (mode === '--write') {
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, code)
  } else
    assert(
      readFileSync(output, 'utf8') === code,
      '契约漂移，请运行 node tools/dev/api-types.mts --write 并检查差异',
    )
  if (mode === '--check')
    execFileSync(
      process.execPath,
      ['node_modules/typescript/bin/tsc', '-p', 'tools/dev/api-types.tsconfig.json'],
      { timeout: 60000, stdio: 'inherit' },
    )
  if (mode === '--emit') process.stdout.write(result.portable)
  else if (mode === '--report') console.log(JSON.stringify(report))
  else console.log(report.summary)
}
