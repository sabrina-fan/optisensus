import { connectGeneratedClient } from '../src/prisma.mts'
import assert from 'node:assert/strict'

export async function preservedEditRows(url: string, flowId: string) {
  const client = await connectGeneratedClient('business', url)
  try {
    const where = { flowId }
    const revisions = { editFlowId: flowId }
    const orderBy = { id: 'asc' }
    const flow = await client.projectEditApprovalFlow.findFirst({ where: { id: flowId } })
    assert.ok(flow)
    return {
      flow,
      events: await client.projectEditApprovalEvent.findMany({ where, orderBy }),
      checkpoints: await client.projectEditApprovalCheckpoint.findMany({ where, orderBy }),
      revisions: await client.projectEditRevision.findMany({ where: revisions, orderBy }),
      annotations: await client.projectEditAnnotation.findMany({ where: revisions, orderBy }),
    }
  } finally {
    await client.$disconnect()
  }
}

export async function runRow(url: string, id: string) {
  const client = await connectGeneratedClient('business', url)
  try {
    const row = await client.bookCreationRun.findFirst({ where: { id } })
    assert.ok(row)
    return row
  } finally {
    await client.$disconnect()
  }
}

export async function seedPendingReceipt(url: string, id: string) {
  const client = await connectGeneratedClient('business', url)
  try {
    await assert.rejects(
      client.bookCreationRun.updateMany({ where: { id }, data: { removedAt: new Date() } }),
      /book_creation_runs_removal_pair/u,
    )
    await client.bookCreationRun.updateMany({
      where: { id },
      data: { render: { stage: 'model-pending', invocationId: 'synthetic-pending' } },
    })
  } finally {
    await client.$disconnect()
  }
}

// 分别构造排队、执行和仅持有租约的窗口，公开请求结束后逐字段比对。
export async function checkBatchWindows(url: string, id: string, remove: () => Promise<{ status: number }>) {
  const client = await connectGeneratedClient('business', url)
  try {
    const where = { id }
    const read = () => client.bookCreationBatch.findFirst({ where })
    const row = await read()
    assert.ok(row)
    const summary = row.summary as Record<string, unknown>
    const items = row.items as Record<string, unknown>[]
    const write = (data: Record<string, unknown>) =>
      client.bookCreationBatch.updateMany({ where, data: { ...data, updatedAt: row.updatedAt } })
    const lease = { token: 'busy', hostname: 'synthetic-host', pid: 1, expiresAt: Date.now() + 60000 }
    try {
      for (const patch of [
        { items: [{ ...items[0], status: 'pending' }, ...items.slice(1)] },
        { items: [{ ...items[0], status: 'running' }, ...items.slice(1)] },
        { summary: { ...summary, lease } },
      ]) {
        await write({ items, summary, ...patch })
        const active = await read()
        assert.equal((await remove()).status, 409)
        assert.deepEqual(await read(), active)
      }
    } finally {
      await write({ items, summary })
    }
    assert.deepEqual(await read(), row)
  } finally {
    await client.$disconnect()
  }
}
