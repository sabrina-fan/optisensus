import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { assertEditError } from './support/edit-approval-http-flow.mts'
import {
  createProjectHistoryHttpHarness,
  type FinalHistory,
  type HistoryAccessView,
  type HistoryDetailView,
} from './support/project-history-http-env.mts'
import { createNamedProject } from './support/projects-http-flow.mts'

const h = createProjectHistoryHttpHarness({ batch: 'histaccess', label: '历史访问链接 API' })

before(h.before)
after(h.after)

function auditEntries(text: string): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) continue
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (typeof parsed === 'object' && parsed !== null) entries.push(parsed as Record<string, unknown>)
    } catch {
      // 非结构化日志行忽略。
    }
  }
  return entries
}

async function createPreview(
  fixture: FinalHistory['fixture'],
  historyId: string,
): Promise<HistoryAccessView> {
  return h.accessOf(
    await h.request(fixture.target, `/${historyId}/access`, {
      method: 'POST',
      body: { purpose: 'preview' },
    }),
  )
}

function assertPreviewFacts(preview: HistoryAccessView, final: FinalHistory['final']): void {
  assert.equal(preview.purpose, 'preview')
  assert.equal(preview.method, 'GET')
  assert.equal(preview.expiresInSeconds, 2)
  assert.equal(preview.outputSha256, final.outputSha256)
  assert.equal(preview.outputBytes, final.outputBytes)
  assert.equal(preview.fileName, final.fileName)
  assert.match(preview.url, /^\/api\/workbench\/workspaces\//u)
  assert.match(preview.apiPath, /^\/v1\/workbench\/workspaces\//u)
  assert.equal(Date.parse(preview.expiresAt) - Date.now() > 0, true)
}

test('访问链接校验摘要与隔离并返回预览下载内容', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histaccess')
  const preview = await createPreview(fixture, entry.historyId)
  assert.equal(preview.historyId, entry.historyId)
  assert.equal(preview.versionNo, 1)
  assertPreviewFacts(preview, final)

  const download = h.accessOf(
    await h.request(fixture.target, `/${entry.historyId}/access`, {
      method: 'POST',
      body: { purpose: 'download' },
    }),
  )
  assert.equal(download.purpose, 'download')
  const cookie = fixture.target.group.account.cookie
  const fetched = await h.ctx().client.request(download.apiPath, { cookie })
  assert.equal(fetched.status, 200, fetched.text)
  assert.equal(fetched.headers.get('content-type')?.startsWith('video/mp4'), true)
  assert.equal(fetched.headers.get('cache-control'), 'no-store')
  assert.match(fetched.headers.get('content-disposition') ?? '', /^attachment;/u)
  assert.equal(fetched.headers.get('x-content-sha256'), final.outputSha256)
  assert.equal(fetched.headers.get('x-history-access-expires-at'), download.expiresAt)
  assert.equal(fetched.headers.get('content-length'), String(final.outputBytes))
  const digest = createHash('sha256').update(fetched.bytes).digest('hex')
  assert.equal(digest, final.outputSha256)
  assert.equal(fetched.bytes.length, final.outputBytes)

  const inlineFetched = await h.ctx().client.request(preview.apiPath, { cookie })
  assert.equal(inlineFetched.status, 200, inlineFetched.text)
  assert.match(inlineFetched.headers.get('content-disposition') ?? '', /^inline;/u)

  const crossProject = await createNamedProject(h.ctx(), fixture.target.group, '链接隔离项目')
  const samePathFetch = await h.ctx().client.request(preview.apiPath, { cookie })
  assert.equal(samePathFetch.status, 200, samePathFetch.text)
  const otherPath = h.historyPath(
    { workspaceId: fixture.target.group.workspaceId },
    crossProject.id,
    `/access/${preview.grantId}`,
  )
  assertEditError(await h.ctx().client.request(otherPath, { cookie }), 404, 'HISTORY_GRANT_NOT_FOUND')
  assertEditError(await h.ctx().client.request(preview.apiPath), 401, 'SESSION_REQUIRED')
})

test('访问链接到期后拒绝且不重新读取成片对象', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histexpirelink')
  const preview = await createPreview(fixture, entry.historyId)
  await new Promise((resolve) => setTimeout(resolve, 2300))
  const requestsBeforeExpired = h.env().platform.requestsFor(final.outputVersionId).length
  assertEditError(
    await h.ctx().client.request(preview.apiPath, { cookie: fixture.target.group.account.cookie }),
    410,
    'HISTORY_ACCESS_EXPIRED',
  )
  assert.equal(h.env().platform.requestsFor(final.outputVersionId).length, requestsBeforeExpired)
})

test('取消删除不改变状态，确认后移入回收区及 60 天到期', async () => {
  const { fixture, entry } = await h.createFinalHistory('histrecycle')
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/recycle`, {
      method: 'POST',
      body: { confirmed: false },
    }),
    422,
    'HISTORY_CONFIRMATION_REQUIRED',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/recycle`, { method: 'POST', body: {} }),
    400,
    'HISTORY_INVALID_INPUT',
  )
  const unchanged = h.detailOf(await h.request(fixture.target, `/${entry.historyId}`))
  assert.equal(unchanged.deleted, false)
  assert.equal(unchanged.deletedAt, null)
  assert.equal(unchanged.expiresAt, null)

  const recycled = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/recycle`, {
      method: 'POST',
      body: { confirmed: true },
    }),
  )
  const recycledDetail = recycled.history as HistoryDetailView
  assert.equal(recycledDetail.deleted, true)
  assert.ok(recycledDetail.deletedAt)
  assert.ok(recycledDetail.expiresAt)
  assert.equal(
    Date.parse(recycledDetail.expiresAt) - Date.parse(recycledDetail.deletedAt),
    60 * 24 * 60 * 60 * 1000,
  )
  assert.equal(recycledDetail.expired, false)
  assert.equal(recycledDetail.restorable, true)
  assert.equal((recycled.recycle as { expiresAt: string }).expiresAt, recycledDetail.expiresAt)
  const activeList = h.listOf(await h.request(fixture.target))
  assert.equal(
    activeList.entries.some((item) => item.historyId === entry.historyId),
    false,
  )
  const deletedList = h.listOf(await h.request(fixture.target, '?deleted=1'))
  assert.equal(deletedList.deleted, true)
  const listedDeleted = deletedList.entries.find((item) => item.historyId === entry.historyId)
  assert.ok(listedDeleted)
  assert.equal(listedDeleted.deleted, true)
  assert.equal(listedDeleted.expiresAt, recycledDetail.expiresAt)
})

test('移入回收区撤销旧链接并拒绝访问、新链接及引用', async () => {
  const { fixture, entry } = await h.createFinalHistory('histrevoke')
  const liveLink = await createPreview(fixture, entry.historyId)
  await h.request(fixture.target, `/${entry.historyId}/recycle`, {
    method: 'POST',
    body: { confirmed: true },
  })
  assertEditError(
    await h.ctx().client.request(liveLink.apiPath, { cookie: fixture.target.group.account.cookie }),
    410,
    'HISTORY_ACCESS_RECYCLED',
  )
  assertEditError(
    await h.request(fixture.target, `/${entry.historyId}/access`, {
      method: 'POST',
      body: { purpose: 'preview' },
    }),
    410,
    'HISTORY_ACCESS_RECYCLED',
  )
  const blockedReference = await h.request(fixture.target, `/${entry.historyId}/references`, {
    method: 'POST',
    body: { holderId: 'recycled-holder' },
  })
  assertEditError(blockedReference, 409, 'HISTORY_DELETED_REFERENCE_FORBIDDEN')
  assert.equal(
    (blockedReference.body as { message?: string }).message,
    '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片',
  )
})

test('恢复前比对原片摘要并幂等返回成功摘要', async () => {
  const { fixture, entry, final } = await h.createFinalHistory('histrestore')
  await h.request(fixture.target, `/${entry.historyId}/recycle`, {
    method: 'POST',
    body: { confirmed: true },
  })
  const restoredBody = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} }),
  )
  assert.equal(restoredBody.restored, true)
  const verification = restoredBody.digestVerification as Record<string, unknown>
  assert.equal(verification.matched, true)
  assert.equal(verification.originalSha256, final.outputSha256)
  assert.equal(verification.verifiedSha256, final.outputSha256)
  assert.equal(verification.originalBytes, final.outputBytes)
  assert.equal(verification.verifiedBytes, final.outputBytes)
  const restored = restoredBody.history as HistoryDetailView
  assert.equal(restored.deleted, false)
  assert.equal(restored.deletedAt, null)
  assert.equal(restored.expiresAt, null)
  const afterRestore = h.detailOf(await h.request(fixture.target, `/${entry.historyId}`))
  assert.equal(afterRestore.deleted, false)
  assert.equal(h.listOf(await h.request(fixture.target)).total, 1)

  const noopRestore = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} }),
  )
  assert.equal(noopRestore.restored, false)
  assert.equal(noopRestore.digestVerification, null)
})

test('两个并发恢复请求只恢复一次、只写一条恢复审计', async () => {
  const { fixture, entry } = await h.createFinalHistory('histrestorerace')
  await h.request(fixture.target, `/${entry.historyId}/recycle`, {
    method: 'POST',
    body: { confirmed: true },
  })
  const gate = h.env().platform.pauseNextRead({ chunkSize: 16 })
  const first = h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} })
  await Promise.race([
    gate.started,
    first.then((response) => assert.fail('恢复请求未进入摘要读取 ' + response.status)),
  ])
  const second = h.bodyOf(
    await h.request(fixture.target, `/${entry.historyId}/restore`, { method: 'POST', body: {} }),
  )
  assert.equal(second.restored, true)
  gate.release()
  const firstBody = h.bodyOf(await first)
  assert.equal(firstBody.restored, false)
  assert.equal(firstBody.digestVerification, null)
  const audits = auditEntries(h.env().running.output()).filter(
    (item) =>
      item.event === 'project_history.audit' &&
      item.action === 'restore_project_history' &&
      item.resourceId === entry.historyId,
  )
  assert.equal(audits.length, 1)
})
