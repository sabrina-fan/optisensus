import assert from 'node:assert/strict'
import type { Page } from './generation-history-fixture.mts'
import type { GenerationFixture, GenerationResponse } from './support/mp-005-generation-flow.mts'

function historyAccess(fx: GenerationFixture, kind: 'image' | 'video', id: string) {
  const { workspaceId, account } = fx.sc.group
  const base = `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${fx.projectA.id}/generation-history`
  const cookie = account.cookie
  return {
    async item(view = 'normal') {
      const result = await fx.harness.request(base + '?kind=' + kind + '&view=' + view, { cookie })
      assert.equal(result.status, 200)
      return (result.body as Page).items.find((row) => row.id === id)
    },
    async change(action: string, version: number, status = 200) {
      const body = { kind, action, items: [{ id, version }] }
      const result = await fx.harness.request(base, { cookie, method: 'POST', body })
      assert.equal(result.status, status, action)
    },
  }
}

export async function verifyReplayVisibility(
  fx: GenerationFixture,
  id: string,
  recover: () => Promise<{ status: number }>,
) {
  const history = historyAccess(fx, 'image', id)
  const first = await history.item()
  assert.ok(first)
  assert.equal(first.protectedReason, null)
  await history.change('hide', 1)
  assert.equal((await recover()).status, 200)
  assert.equal(await history.item(), undefined)
  assert.equal((await history.item('hidden'))?.version, 2)
  await history.change('trash', 2)
  assert.equal((await recover()).status, 200)
  assert.equal(await history.item(), undefined)
  assert.equal(await history.item('hidden'), undefined)
  assert.equal((await history.item('trash'))?.version, 3)
  await history.change('restore', 3)
  assert.equal((await history.item('hidden'))?.version, 4)
  await history.change('unhide', 4)
  assert.deepEqual(await history.item(), { ...first, version: 5 })
}

export async function expectHistory(
  fx: GenerationFixture,
  kind: 'image' | 'video',
  response: GenerationResponse,
) {
  const { invocation, registered } = response
  const rows = await fx.assets.generationHistory.findMany({ where: { id: invocation.invocationId } })
  assert.equal(rows.length, 1, '每个已受理的生成调用只保留一个有明确归属的历史项')
  const row = rows[0]!
  assert.equal(row.workspaceId, fx.sc.group.workspaceId)
  assert.equal(row.ownerNamespace, fx.ns)
  assert.equal(row.projectId, fx.projectA.id)
  assert.equal(row.userId, fx.ownerId)
  assert.equal(row.kind, kind)
  assert.equal(row.model, invocation.modelId)
  assert.equal(row.state, invocation.status)
  if (row.state === 'pending') assert.equal(row.pendingReview, true)
  assert.deepEqual(
    row.outputs,
    registered.map(({ assetId, version }) => ({
      assetId,
      versionId: version.versionId,
    })),
  )
  assert.equal(row.version, 1)
  assert.equal(row.hiddenAt, null)
  assert.equal(row.trashedAt, null)
  const history = historyAccess(fx, kind, invocation.invocationId)
  const listed = await history.item()
  assert.ok(listed?.mine)
  assert.deepEqual(
    listed.outputs,
    registered.map(({ assetId, version: { versionId, fileName, contentType, byteSize } }) => ({
      assetId,
      versionId,
      fileName,
      contentType,
      byteSize,
    })),
  )
  if (row.state === 'pending') {
    assert.equal(listed.protectedReason, 'pending')
    await history.change('trash', 1, 409)
  }
  return row
}
