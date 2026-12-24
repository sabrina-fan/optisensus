import { test, expect } from 'vitest'
import { plan } from './verify-plan.mts'
import { dependencyMatrix, removalImpact } from './review.mts'

const files = ['a/x.ts', 'b/y.ts', 'b/z.ts', 'c/k.ts', 'd/d.ts']
const edge = (source: string, ...names: string[]) => ({
  source,
  dependencies: names.map((resolved) => ({ module: resolved, resolved })),
})
const graph = [
  edge('a/x.ts', 'b/y.ts', 'b/y.ts', 'b/z.ts', 'react'),
  edge('c/k.ts', 'a/x.ts'),
  edge('b/y.ts', 'b/z.ts'),
  edge('d/d.ts', 'c/k.ts'),
]
test('矩阵按唯一跨目录文件引用计数，模拟移除区分直接、间接调用方', () => {
  expect(dependencyMatrix(files, graph)).toContainEqual({ from: 'a', to: 'b', count: 2 })
  expect(removalImpact(files, graph, 'b')).toEqual({ direct: ['a/x.ts'], indirect: ['c/k.ts', 'd/d.ts'] })
  expect(removalImpact(files, graph, 'd')).toEqual({ direct: [], indirect: [] })
})
test('架构选项白名单可复验，不接受任意参数', () => {
  for (const view of ['matrix', 'deep', 'diff', 'fitness', 'erosion', 'hotspots'])
    expect(plan(['architecture', '--' + view]).argv).toContain('--' + view)
  expect(() => plan(['architecture', '--bad'])).toThrow(/未知架构选项/)
})
test('例外区分已用、新增和遗留未使用，缺少历史不推断新增', async () => {
  const { exceptions } = await import('./review.mts')
  const current = ['cy-studio/a -> cy-studio/b', 'cy-studio/a -> cy-studio/c']
  const a = 'modules/cy-studio/a/api.ts'
  const b = 'modules/cy-studio/b/api.ts'
  const edges = [edge(a, 'bridge.ts'), edge('bridge.ts', b), edge(b)]
  expect(exceptions(edges, current, [current[0]!])).toMatchObject({
    added: [current[1]],
    unused: [current[1]],
    used: [current[0]],
  })
  expect(exceptions(edges, current, null).added).toBeNull()
})
test('优先评审跨目录且近期反复修改的接口，排除目录内调用', async () => {
  const { candidates } = await import('./review.mts')
  expect(
    candidates(files, graph, [
      ['b/y.ts', 5],
      ['a/x.ts', 2],
    ])[0],
  ).toEqual({ file: 'b/y.ts', changes: 5, callers: ['a/x.ts'] })
})
