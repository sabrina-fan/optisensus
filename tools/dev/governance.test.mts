import { test, expect } from 'vitest'
import { policyViolations } from '../migration/policy.mts'
test('同工作台跨功能也要有单向授权，不能利用转发绕过', () => {
  const a = 'modules/cy-studio/a/api.ts',
    b = 'modules/cy-studio/b/api.ts'
  const graph = [
    { source: a, dependencies: [{ module: b, resolved: b }] },
    { source: b, dependencies: [] },
  ]
  expect(policyViolations(graph).map((v) => v.rule.name)).toContain('feature-allowlist')
  expect(policyViolations(graph, ['cy-studio/a -> cy-studio/b'])).toEqual([])
  const bridge = 'bridge.ts'
  const indirect = [
    { source: a, dependencies: [{ module: bridge, resolved: bridge }] },
    { source: bridge, dependencies: [{ module: b, resolved: b }] },
  ]
  expect(policyViolations(indirect).map((v) => v.rule.name)).toContain('feature-allowlist')
})

test('共享播放器变动覆盖四个消费者，单页变动只跑该页，未知文件全量', async () => {
  const { affected } = await import('./impact.mts')
  const ids = ['IC-003', 'CY-007', 'JM-012', 'JM-013']
  const graph = ids.map((source) => ({ source, dependencies: [{ module: 'player', resolved: 'player' }] }))
  const registry = Object.fromEntries(ids.map((id) => [id, [id]]))
  expect(affected(['player'], graph, registry)).toEqual(ids.sort())
  expect(affected(['JM-012'], graph, registry)).toEqual(['JM-012'])
  expect(affected(['unknown'], graph, registry)).toBeNull()
})

test('新增债务不能挤占其他文件或规则的存量，公共目录膨胀时报警', async () => {
  const { newDebt, cohesion } = await import('./health.mts')
  const issue = { file: 'a', code: 'depth', message: 'deep' }
  expect(newDebt([issue, { ...issue, file: 'b' }], [issue])).toEqual([{ ...issue, file: 'b' }])
  expect(newDebt([issue, issue], [issue])).toEqual([issue])
  const names = Array.from({ length: 21 }, (_, i) => 'packages/utils/' + i + '.ts')
  expect(cohesion(names, []).at(0)).toMatchObject({ warning: true, components: 21 })
})

test('声明变化或 gzip 体积超标阻断，合法声明和预算通过', async () => {
  const { verifyApi, checkSize } = await import('./budgets.mts')
  expect(() => verifyApi('export type A=string', 'export type A=number')).toThrow(/声明/)
  expect(() => verifyApi('same', 'same')).not.toThrow()
  expect(() => checkSize([Buffer.from('one')], 1)).toThrow(/预算/)
  expect(checkSize([Buffer.from('one')], 100)).toBeGreaterThan(0)
})

test('运行中位数排除单次抖动，比上次慢两成且超过 50ms 时标记', async () => {
  const { timing } = await import('./health.mts')
  expect(timing([100, 101, 102, 120, 5000], 300, 100)).toMatchObject({ median: 102, regressed: false })
  expect(timing([170, 166, 180, 180, 190], 150, 100)).toMatchObject({
    median: 180,
    regressed: true,
    over: true,
  })
})

test('同一改动存在没有登记的调用分支时必须全量', async () => {
  const { affected } = await import('./impact.mts')
  const graph = ['known', 'missing'].map((source) => ({
    source,
    dependencies: [{ module: 'base', resolved: 'base' }],
  }))
  expect(affected(['base'], graph, { first: ['known'] })).toBeNull()
})
