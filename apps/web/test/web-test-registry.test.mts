import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { matchesGlob } from 'node:path'
import { test } from 'node:test'
import local from '../playwright.config.mts'
import remote from '../playwright.remote.config.mts'

const web = new URL('../', import.meta.url)
const files = readdirSync(new URL('test/', web))
  .filter((name) => /\.(test|spec)\.mts$/u.test(name))
  .map((name) => `test/${name}`)
  .sort()
const { scripts } = JSON.parse(readFileSync(new URL('package.json', web), 'utf8')) as {
  scripts: Record<string, string>
}

function owner(file: string): string {
  if (file.endsWith('-remote.spec.mts')) return 'test:remote'
  if (file.endsWith('.spec.mts')) return 'test'
  if (file.startsWith('test/qa-')) return 'test:qa'
  if (file === 'test/cy-015-book-studio-batch-browser.test.mts') return 'test:book-batch'
  if (file === 'test/ic-013-hypit-live.test.mts') return 'test:hypit-live'
  return 'test'
}

function playwrightFiles(config: typeof local): string[] {
  assert.equal(config.testDir, './test')
  assert.equal(config.grep, undefined)
  assert.equal(config.grepInvert, undefined)
  assert.equal(config.shard, undefined)
  const { testMatch, testIgnore } = config
  assert.ok(typeof testMatch === 'string')
  assert.ok(testIgnore === undefined || typeof testIgnore === 'string')
  return files.filter(
    (file) => matchesGlob(file, testMatch) && (!testIgnore || !matchesGlob(file, testIgnore)),
  )
}

function expand(pattern: string): string[] {
  const path = pattern.replace(/^(['"])(.+)\1$/u, '$2').replace(/^\.\//u, '')
  assert.match(path, /^test\/[\w.*?-]+\.test\.mts$/u)
  const matches = files.filter((file) => matchesGlob(file, path))
  assert.ok(matches.length, `未匹配测试文件：${pattern}`)
  return matches
}

// 只接受仓内使用的命令和运行参数，避免把筛选条件或其他命令的参数算作测试。
function registered(command: string): string[] {
  const line = command.trim()
  if (line === 'pnpm build') return []
  if (line === 'playwright test -c playwright.config.mts') return playwrightFiles(local)
  if (line === 'playwright test -c playwright.remote.config.mts') return playwrightFiles(remote)
  if (line === 'bash test/ic-013-hypit-live.sh') {
    const outer = readFileSync(new URL('test/ic-013-hypit-live.sh', web), 'utf8')
    const inner = readFileSync(new URL('test/support/ic-013-live-linux.sh', web), 'utf8')
    assert.match(outer, /sh apps\/web\/test\/support\/ic-013-live-linux\.sh'$/mu)
    assert.match(inner, /node --test apps\/web\/test\/ic-013-hypit-live\.test\.mts$/mu)
    return ['test/ic-013-hypit-live.test.mts']
  }
  const runner = /^node\s+(?:\.\.\/\.\.\/tools\/dev\/node-test\.mts|--test)\s+/u.exec(line)
  assert.ok(runner, `无法核对测试入口：${line}`)
  const args = line.slice(runner[0].length).split(/\s+/u)
  while (/^--test-(concurrency|timeout)=[1-9]\d*$/u.test(args[0] ?? '')) args.shift()
  assert.ok(args.length, '缺少 Node 测试路径')
  return args.flatMap(expand)
}

test('Node glob 展开为文件，筛选参数和 Playwright 位置参数不能冒充登记', () => {
  const file = 'test/web-test-registry.test.mts'
  assert.deepEqual(registered("node --test 'test/web-test-registr?.test.mts'"), [file])
  assert.throws(() => registered(`node --test --test-name-pattern=none ${file}`))
  assert.throws(() => registered(`playwright test -c playwright.config.mts ${file}`))
})

test('Web 测试文件由指定入口各执行一次', () => {
  const entries = Object.entries(scripts).filter(([name]) => name === 'test' || name.startsWith('test:'))
  const actual = entries.flatMap(([name, script]) =>
    script
      .split('&&')
      .flatMap(registered)
      .map((file) => `${name} ${file}`),
  )
  const expected = files.map((file) => `${owner(file)} ${file}`)
  const missing = expected.filter((entry) => !actual.includes(entry))
  const extra = actual.filter((entry, index) => !expected.includes(entry) || actual.indexOf(entry) !== index)
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] })
})
