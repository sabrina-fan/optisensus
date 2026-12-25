import assert from 'node:assert/strict'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import { configure, createJob, eventsOf, get, harness, jobBody, post } from './frame-studio-http-helpers.mts'
import {
  addStudioMember,
  removeStudioMember,
  revokeStudioCyEntitlement,
} from './frame-studio-auth-helpers.mts'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await delay(20)
  }
  return predicate()
}

async function reconcile(sc: StudioScenario, jobId: string): Promise<Record<string, unknown>> {
  const response = await post(sc, `${harness().jobPath(sc)}/${jobId}/reconcile`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { job: Record<string, unknown> }).job
}

async function openStream(sc: StudioScenario, cookie: string, jobId: string) {
  const controller = new AbortController()
  const response = await fetch(`${harness().base}${harness().jobPath(sc)}/${jobId}/events/stream`, {
    headers: { Cookie: cookie, Accept: 'text/event-stream' },
    signal: controller.signal,
  })
  if (response.status !== 200) {
    const text = await response.text()
    controller.abort()
    assert.fail(`事件流连接失败 ${response.status}: ${text}`)
  }
  assert.equal(response.headers.get('content-type')?.startsWith('text/event-stream'), true)
  assert.equal(response.headers.get('cache-control'), 'no-store, no-transform')
  return { controller, response }
}

function startReader(response: Response) {
  let text = ''
  let closed = false
  let closedAt = 0
  let lastChunkAt = 0
  const decoder = new TextDecoder()
  const reading = (async () => {
    const reader = response.body!.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        text += decoder.decode(value, { stream: true })
        lastChunkAt = Date.now()
      }
    } catch {
      // 主动中止或对端关闭均视为流结束。
    } finally {
      closed = true
      closedAt = Date.now()
    }
  })()
  return {
    reading,
    get text() {
      return text
    },
    get closed() {
      return closed
    },
    get closedAt() {
      return closedAt
    },
    get lastChunkAt() {
      return lastChunkAt
    },
  }
}

async function streamDenied(cookie: string, path: string): Promise<number> {
  const response = await fetch(`${harness().base}${path}`, {
    headers: { Cookie: cookie, Accept: 'text/event-stream' },
    signal: AbortSignal.timeout(2000),
  })
  await response.arrayBuffer()
  return response.status
}

async function acceptedJob(label: string, intentKey: string) {
  const sc = await harness().scenario(label)
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  harness().platform.setExecutionDelay(1500)
  const created = await createJob(sc, jobBody(intentKey, uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const job = await reconcile(sc, jobId)
  assert.ok(job.executionId, JSON.stringify(job))
  assert.equal(job.status, 'accepted', JSON.stringify(job))
  return { sc, jobId }
}

async function assertStreamClosed(
  stream: ReturnType<typeof startReader>,
  revokeAt: number,
  label: string,
): Promise<void> {
  const closed = await waitFor(() => stream.closed, 900)
  assert.ok(closed, `${label} 撤权后事件流未立即关闭: ${stream.text}`)
  const closedAfterMs = stream.closedAt - revokeAt
  assert.ok(closedAfterMs < 800, `${label} 撤权后关闭过慢: ${closedAfterMs}ms`)
  assert.equal(stream.text.includes('event: end'), false, `${label} 不应发送结束事件: ${stream.text}`)
  assert.equal(stream.text.includes('"reason":"timeout"'), false)
}

async function memberStreamRevocationFlow(): Promise<void> {
  const { sc, jobId } = await acceptedJob('stream-revoke-member', 'stream-member-job')
  const member = await addStudioMember(harness(), sc, `stream-member-${Date.now()}@example.test`, 'member')
  const { controller, response } = await openStream(sc, member.cookie, jobId)
  const stream = startReader(response)
  try {
    assert.ok(await waitFor(() => stream.text.includes('event: task'), 2000), stream.text)
    const revokeAt = Date.now()
    await removeStudioMember(harness(), sc, member.userId)
    await assertStreamClosed(stream, revokeAt, '成员移除')
    const closedAfterMs = stream.closedAt - revokeAt
    const textAtClose = stream.text
    await delay(1650)
    let done = await reconcile(sc, jobId)
    for (let attempt = 0; attempt < 20 && done.status !== 'succeeded'; attempt += 1) {
      await delay(100)
      done = await reconcile(sc, jobId)
    }
    assert.equal(done.status, 'succeeded', JSON.stringify(done))
    await delay(300)
    assert.equal(stream.text, textAtClose, '撤权关闭后不应继续推送事件')
    const events = await eventsOf(sc, jobId)
    assert.ok(events.some((event) => event.type === 'frame.output_registered'))
    assert.equal(stream.text.includes('frame.output_registered'), false)
    const reconnect = await streamDenied(member.cookie, `${harness().jobPath(sc)}/${jobId}/events/stream`)
    assert.equal(reconnect, 403)
    const deniedEvents = await fetch(`${harness().base}${harness().jobPath(sc)}/${jobId}/events`, {
      headers: { Cookie: member.cookie, Accept: 'application/json' },
    })
    assert.equal(deniedEvents.status, 403)
    console.log(
      'FRAME05_STREAM_REVOCATION_RECORD',
      JSON.stringify({
        kind: 'member_removed',
        revokeAt: new Date(revokeAt).toISOString(),
        lastChunkAt: new Date(stream.lastChunkAt).toISOString(),
        closedAt: new Date(stream.closedAt).toISOString(),
        closedAfterMs,
        endEventSent: stream.text.includes('event: end'),
        bytesAfterCloseChanged: stream.text !== textAtClose,
      }),
    )
  } finally {
    controller.abort()
  }
}

async function entitlementStreamRevocationFlow(): Promise<void> {
  const { sc, jobId } = await acceptedJob('stream-revoke-entitlement', 'stream-entitlement-job')
  const owner = sc.group.account
  const { controller, response } = await openStream(sc, owner.cookie, jobId)
  const stream = startReader(response)
  try {
    assert.ok(await waitFor(() => stream.text.includes('event: task'), 2000), stream.text)
    const revokeAt = Date.now()
    await revokeStudioCyEntitlement(harness(), sc)
    await assertStreamClosed(stream, revokeAt, '撤销权益')
    const closedAfterMs = stream.closedAt - revokeAt
    const textAtClose = stream.text
    await delay(300)
    assert.equal(stream.text, textAtClose)
    const reconnect = await streamDenied(owner.cookie, `${harness().jobPath(sc)}/${jobId}/events/stream`)
    assert.equal(reconnect, 403)
    const deniedJob = await get(sc, `${harness().jobPath(sc)}/${jobId}`)
    assert.equal(deniedJob.status, 403)
    console.log(
      'FRAME05_STREAM_REVOCATION_RECORD',
      JSON.stringify({
        kind: 'cy_entitlement_revoked',
        revokeAt: new Date(revokeAt).toISOString(),
        lastChunkAt: new Date(stream.lastChunkAt).toISOString(),
        closedAt: new Date(stream.closedAt).toISOString(),
        closedAfterMs,
        endEventSent: stream.text.includes('event: end'),
        bytesAfterCloseChanged: stream.text !== textAtClose,
      }),
    )
  } finally {
    controller.abort()
  }
}

export async function runStreamRevocationFlow(): Promise<void> {
  await memberStreamRevocationFlow()
  await entitlementStreamRevocationFlow()
}
