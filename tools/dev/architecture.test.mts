import { expect, test } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { duplication, coupling } from './metrics.mts'

test('只统计变更行的重复，两段重叠也只计一次，缺基线不能报零', () => {
  const lines = new Map([['a', new Set([1, 2, 3, 4])]])
  expect(
    duplication(lines, [
      { name: 'a', start: 3, end: 9 },
      { name: 'a', start: 4, end: 6 },
      { name: 'b', start: 1, end: 2 },
    ]),
  ).toEqual({ added: 4, repeated: 2, percent: 50 })
  expect(duplication(new Map(), []).percent).toBeNull()
})
test('目录依赖去掉重复、目录内引用和外部库', () => {
  const dependencies = ['b/f.ts', 'b/g.ts', 'a/f.ts', 'react'].map((resolved) => ({
    module: resolved,
    resolved,
  }))
  const result = coupling(['a/f.ts', 'b/f.ts', 'b/g.ts'], [{ source: 'a/f.ts', dependencies }])
  expect(result.find((x) => x.name === 'a')?.outgoing).toEqual(['b'])
  expect(result.find((x) => x.name === 'b')?.incoming).toEqual(['a'])
})

test('目录新增引用与移除分别报告，出向依赖增长触发提醒，无基线不判为新增', async () => {
  const { compareGraphs } = await import('./metrics.mts')
  const graph = (targets: string[]) =>
    coupling(
      ['a/i.ts', 'b/i.ts', 'c/i.ts', 'd/i.ts'],
      [{ source: 'a/i.ts', dependencies: targets.map((module) => ({ module, resolved: module + '/i.ts' })) }],
    )
  const now = graph(['c', 'd'])
  const diff = compareGraphs(graph(['b']), now)
  expect(diff?.added).toEqual(['a → c', 'a → d'])
  expect(diff?.removed).toEqual(['a → b'])
  expect(diff?.growth).toContainEqual({ name: 'a', before: 1, after: 2 })
  expect(compareGraphs(undefined, now)).toBeNull()
})

test('批量 diff 识别含空格中文路径、增删行以及仅文件权限变化', async () => {
  const { diffLines } = await import('./metrics.mts')
  const lines = diffLines(
    ':100644 100644 123 456 M\0目录/a b.ts\0:100644 100755 111 111 M\0b.ts\0\0diff --git a/a b/a\n@@ -1,0 +2,2 @@\n+a\n+b\n@@ -4 +6,0 @@\n-c\ndiff --git a/b b/b\nold mode 100644\nnew mode 100755\n',
  )
  expect(lines.get('目录/a b.ts')).toEqual(new Set([2, 3]))
  expect(lines.get('b.ts')).toEqual(new Set())
  expect(diffLines('').size).toBe(0)
})

test('基线工作区包链接可解析内部依赖', async () => {
  const { linkWorkspacePackages } = await import('./baseline.mts')
  const dir = mkdtempSync(resolve('.cache', 'baseline-link-'))
  try {
    const packageDir = resolve(dir, 'packages/ui')
    mkdirSync(packageDir, { recursive: true })
    writeFileSync(
      resolve(packageDir, 'package.json'),
      JSON.stringify({ name: '@optisensus/ui', exports: './src/index.ts' }),
    )
    linkWorkspacePackages(dir, ['packages/ui/package.json'])
    const linked = resolve(dir, 'node_modules/@optisensus/ui')
    expect(realpathSync(linked)).toBe(realpathSync(packageDir))
    expect(readFileSync(resolve(linked, 'package.json'), 'utf8')).toContain('@optisensus/ui')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
