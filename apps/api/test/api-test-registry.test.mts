import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const apiDir = fileURLToPath(new URL('../', import.meta.url))
const packagePath = join(apiDir, 'package.json')
const testDir = join(apiDir, 'test')

type Manifest = { scripts?: Record<string, string> }

function testScripts(): [string, string][] {
  const scripts = (JSON.parse(readFileSync(packagePath, 'utf8')) as Manifest).scripts ?? {}
  const entries = Object.entries(scripts).filter(([name]) => name === 'test' || name.startsWith('test:'))
  return entries.filter(([name, command]) => {
    if (name !== 'test:render-docker') return true
    // Docker 在独立环境下复跑已登记的测试，入口本身不拥有第二份测试清单。
    const runner = 'test/support/render-docker-suite.mts'
    assert.ok(command.endsWith('node ' + runner))
    const script = readFileSync(join(apiDir, runner), 'utf8')
    const inner = 'test/support/render-docker-suite-inner.sh'
    assert.ok(script.includes(inner))
    const suite = readFileSync(join(apiDir, inner), 'utf8')
    const selected = registeredTests(suite.replaceAll('apps/api/test/', 'test/'))
    assert.ok(selected.length > 0)
    const owned = registeredTests(scripts.test ?? '')
    for (const file of selected) assert.ok(owned.includes(file), file)
    return false
  })
}

function registeredTests(script: string): string[] {
  return [...script.matchAll(/(?:^|\s)(test\/[A-Za-z0-9_.-]+\.test\.mts)(?=\s|$)/gu)].map(
    (match) => match[1]!,
  )
}

test('API 测试入口显式注册全部测试文件且不重复、不引用不存在的文件', () => {
  const existing = readdirSync(testDir)
    .filter((name) => name.endsWith('.test.mts'))
    .map((name) => `test/${name}`)
    .sort()
  const entries = testScripts().map(([name, script]) => [name, registeredTests(script)] as const)
  assert.ok(entries.length > 0, '缺少 pnpm test 入口')
  const counts = new Map<string, string[]>()
  for (const [scriptName, files] of entries) {
    assert.ok(files.length > 0, `${scriptName} 未注册任何测试文件`)
    for (const file of files) {
      const scripts = counts.get(file) ?? []
      scripts.push(scriptName)
      counts.set(file, scripts)
    }
  }
  const missing = existing.filter((file) => !counts.has(file))
  const unknown = [...counts.keys()].filter((file) => !existing.includes(file)).sort()
  const duplicates = [...counts.entries()].filter(([, scripts]) => scripts.length > 1)
  assert.deepEqual(
    { missing, unknown, duplicates },
    { missing: [], unknown: [], duplicates: [] },
    `API 测试文件必须在且只能在一个 pnpm test* 入口注册：${JSON.stringify(
      { missing, unknown, duplicates },
      null,
      2,
    )}`,
  )
})
