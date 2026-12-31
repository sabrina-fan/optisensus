import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FlowContext } from './identity-http-fixtures.mts'
import { projectsPath } from './permissions-http-flow.mts'
import {
  assertProjectListed,
  createNamedProject,
  createSyntheticGroup,
  projectOf,
  type SyntheticGroup,
} from './projects-http-flow.mts'

async function verifyConcurrentRenames(ctx: FlowContext) {
  const group = await createSyntheticGroup(ctx, 'rename', 'ic')
  const original = await createNamedProject(ctx, group, '并发改名前')
  const path = projectsPath(group.workspaceId, group.workbench)
  const url = `${path}/${original.id}`
  const cookie = group.account.cookie
  const names = Array.from({ length: 12 }, (_, i) => `并发改名第${i + 1}稿`)
  const saved = await Promise.all(
    names.map(async (name) => {
      const response = await ctx.client.request(url, { method: 'PATCH', cookie, body: { name } })
      const project = projectOf(response)
      assert.equal(project.id, original.id)
      assert.equal(project.name, name)
      return project
    }),
  )
  saved.sort((a, b) => a.version - b.version)
  assert.deepEqual(
    saved.map((p) => p.version),
    names.map((_, i) => original.version + i + 1),
  )
  const latest = saved.at(-1)!
  assert.deepEqual(projectOf(await ctx.client.request(url, { cookie })), latest)
  assertProjectListed(await ctx.client.request(path, { cookie }), latest)
}

async function verifyConcurrentScopeIsolation(ctx: FlowContext) {
  const [a, b] = await Promise.all([
    createSyntheticGroup(ctx, 'batch-a', 'ic'),
    createSyntheticGroup(ctx, 'batch-b', 'ic'),
  ])
  const first = await createNamedProject(ctx, a, '甲空间初稿')
  const second = await createNamedProject(ctx, b, '乙空间初稿')
  const left = projectsPath(a.workspaceId, 'ic')
  const right = projectsPath(b.workspaceId, 'ic')
  const read = (group: SyntheticGroup, path: string) =>
    ctx.client.request(path, { cookie: group.account.cookie })
  const [own, other, denied, wrongSpace, listA, listB, repeated] = await Promise.all([
    read(a, `${left}/${first.id}`),
    read(b, `${right}/${second.id}`),
    read(b, `${left}/${first.id}`),
    read(a, `${left}/${second.id}`),
    read(a, left),
    read(b, right),
    read(a, `${left}/${first.id}`),
  ])
  assert.deepEqual(projectOf(own), first)
  assert.deepEqual(projectOf(repeated), first)
  assert.deepEqual(projectOf(other), second)
  for (const response of [denied, wrongSpace]) {
    assert.equal(response.status, 403)
    for (const value of [first.name, second.name, a.namespace, b.namespace]) {
      assert.ok(!response.text.includes(value))
    }
  }
  assertProjectListed(listA, first)
  assertProjectListed(listB, second)
  assert.ok(!listA.text.includes(second.id))
  assert.ok(!listB.text.includes(first.id))
}

export function registerConcurrentProjectTests(projectContext: () => FlowContext) {
  test('同一项目并发改名，每次响应返回本次写入的名称和唯一版本，重开及列表保留最后版本', () =>
    verifyConcurrentRenames(projectContext()))
  test('同时读取不同空间及越权项目，详情和列表只返回当前用户获准的数据', () =>
    verifyConcurrentScopeIsolation(projectContext()))
}
