import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { checkImports } from './inventory.mts'
import { scratch } from './scratch.mts'
import { pathToFileURL } from 'node:url'
import { probes } from './contracts.mts'
// 每条语句使用独立入口，一次扫描后逐文件核对，防止某条违规掩盖漏检。
async function assertBlocked(dir: string, statements: string[], rule: string, error: RegExp) {
  const paths = statements.map((statement, index) => {
    const path = join(dir, `case-${index}.mts`)
    writeFileSync(path, statement)
    return path
  })
  const report = join(dir, 'blocked.json')
  await assert.rejects(checkImports(paths, report), error)
  const { summary } = JSON.parse(readFileSync(report, 'utf8')) as {
    summary: { violations: { from: string; rule: { name: string } }[] }
  }
  assert.equal(summary.violations.length, paths.length)
  for (const path of paths) {
    assert.equal(summary.violations.find((v) => v.from === path)?.rule.name, rule, path)
  }
}

test('阻断大小写变体、静态导入、类型导入、再导出和动态字面量导入旧源码并保留报告', async (t) => {
  const path = scratch(t)
  const report = join(dirname(path), 'dependencies.json')
  const source = `../../../${probes['IC-006']!.path}`
  await assertBlocked(
    dirname(path),
    [
      `import '${source}'`,
      `import type { X } from '${source}'`,
      `await import('${source}')`,
      `export * from '${source.replace('references', 'References')}'`,
      `require('${source.replace('references', 'REFERENCES')}')`,
    ],
    'no-snapshot-import',
    /参考源码导入/,
  )
  writeFileSync(path, "import 'node:fs'")
  await checkImports([path], report)
  assert.deepEqual(JSON.parse(readFileSync(report, 'utf8')).summary.violations, [])
})

test('中台源码路径即使无法解析也必须拦截，允许近似名称', async (t) => {
  const path = scratch(t)
  const report = join(dirname(path), 'dependencies.json')
  const missing = resolve(dirname(path), 'tc-agent-runtime/platform/missing.ts')
  const targets = [
    '../../../../tc-agent-runtime/platform/missing.ts',
    '../../../../TC-Agent-Runtime',
    String.raw`..\..\tc-agent-runtime\platform\missing.ts`,
    missing,
    pathToFileURL(missing).href,
  ]
  await assertBlocked(
    dirname(path),
    targets.map((target) => `import ${JSON.stringify(target)}`),
    'no-runtime-source',
    /no-runtime-source/,
  )
  mkdirSync(join(dirname(path), 'tc-agent-runtime-sdk'))
  writeFileSync(join(dirname(path), 'tc-agent-runtime-sdk/index.ts'), 'export {}')
  writeFileSync(path, "import './tc-agent-runtime-sdk/index.ts'")
  await checkImports([path], report)
})
