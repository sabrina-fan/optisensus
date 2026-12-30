import assert from 'node:assert/strict'
import type { GenerationFixture, GenerationResponse } from './support/mp-005-generation-flow.mts'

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
  return row
}
