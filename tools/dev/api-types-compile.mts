import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { API } from 'typescript/unstable/sync'
import type { expanded } from './api-types-report.mts'

type Expansion = ReturnType<typeof expanded>

function qualify(text: string) {
  return text.replace(/\b((?:Dto|Policy)_[a-f0-9]{16})\b/gu, 'ContractsGenerated.$1')
}

function assertions(checks: Expansion['checks']) {
  const lines = ['type Assignable<Source extends Target, Target> = Source']
  for (const [name, pair] of checks) {
    for (const link of [...pair.requests, ...pair.responses]) {
      lines.push('// ' + name)
      lines.push(
        'type Forward' +
          lines.length +
          '=Assignable<' +
          qualify(link.source) +
          ',' +
          qualify(link.target) +
          '>',
      )
    }
  }
  return lines.join('\n')
}

// 把完整生成物作为虚拟源码交给同版本编译器。项目文件和挂载表始终只读。
export function compile({ source: generated, checks }: Expansion & { source: string }) {
  const file = resolve('apps/web/lib/business-api/generated/contracts.ts')
  const config = resolve('tools/dev/api-types.tsconfig.json')
  const source = generated + assertions(checks)
  const api = new API({ fs: { readFile: (name) => (name === file ? source : undefined) } })
  try {
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config)
    assert(project)
    const program = project.program
    const errors = [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)]
    for (const e of errors.slice(0, 5)) console.error(e.code, e.text, source.slice(e.pos - 80, e.end + 80))
    assert.equal(errors.length, 0, '完整浏览器契约编译失败')
  } finally {
    api.close()
  }
}
