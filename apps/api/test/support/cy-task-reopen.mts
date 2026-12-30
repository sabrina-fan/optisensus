import assert from 'node:assert/strict'
import { createNamedProject, type SyntheticGroup } from './projects-http-flow.mts'
import { fetchCreationCatalog, type CreationRunView } from './book-studio-creation-http-support.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
type Result = { status: number; text: string }
export async function removal(version: number, post: (body: unknown) => Promise<Result>) {
  const body = { confirmed: true, version }
  for (const [input, status] of [
    [{ version }, 400],
    [{ ...body, confirmed: false }, 400],
    [{ ...body, extra: true }, 400],
    [{ ...body, version: version + 1 }, 409],
  ] as const) {
    const r = await post(input)
    assert.equal(r.status, status, r.text)
  }
  const results = await Promise.all([post(body), post(body)])
  assert.deepEqual(
    results.map((x) => x.status).sort((a, b) => a - b),
    [200, 404],
  )
  assert.equal((await post(body)).status, 404)
}
export async function reopenBook(ctx: PermissionContext, group: SyntheticGroup, first: CreationRunView) {
  const project = await createNamedProject(ctx, group, '图书任务历史')
  const base =
    '/v1/workbench/workspaces/' +
    group.workspaceId +
    '/workbenches/cy/projects/' +
    project.id +
    '/history/tasks'
  const change = (action: string, updatedAt: string) =>
    ctx.client.request(base + '/book/' + first.id + '/' + action, {
      cookie: group.account.cookie,
      method: 'POST',
      body: { confirmed: true, version: first.version, updatedAt },
    })
  const closed = await change('close', first.updatedAt)
  assert.equal(closed.status, 200, closed.text)
  assert.ok(!(await fetchCreationCatalog(ctx, group, first.bookId)).runs.some((run) => run.id === first.id))
  const recent = await ctx.client.request(base, { cookie: group.account.cookie })
  assert.equal((recent.body as { tasks: { id: string }[] }).tasks[0]?.id, first.id)
  const reopened = await change('reopen', (closed.body as { updatedAt: string }).updatedAt)
  assert.equal(reopened.status, 200, reopened.text)
  const restored = (await fetchCreationCatalog(ctx, group, first.bookId)).runs.find(
    (run) => run.id === first.id,
  )
  assert.equal(restored?.version, first.version)
  assert.equal(restored?.draftExportId, first.draftExportId)
}
