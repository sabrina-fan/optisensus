import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import {
  configure,
  createJob,
  eventsOf,
  futureIso,
  harness,
  jobBody,
  sha256Hex,
  waitTerminal,
} from './frame-studio-http-helpers.mts'
import {
  addStudioMember,
  removeStudioMember,
  revokeStudioCyEntitlement,
  signInStudioAccount,
} from './frame-studio-auth-helpers.mts'
import { permissionChangedPassword } from './permissions-http-flow.mts'

type Link = { token: string; expiresAt: string; expiresAtMs: number; issuedAt: string }
type ReadTiming = { lastReadableAt: number; headers: Record<string, string>; downloaded: Buffer }

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function requestAs(cookie: string, method: 'GET' | 'POST', path: string, body?: unknown) {
  return createApiClient(harness().base).request(path, {
    method,
    cookie,
    ...(body === undefined ? {} : { body }),
  })
}

async function streamDeniedStatus(cookie: string, path: string): Promise<number> {
  const response = await fetch(`${harness().base}${path}`, {
    headers: cookie.length === 0 ? {} : { Cookie: cookie, Accept: 'text/event-stream' },
  })
  await response.arrayBuffer()
  return response.status
}

async function prepareSucceededJob(label: string, intentKey: string) {
  const sc = await harness().scenario(label)
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const created = await createJob(sc, jobBody(intentKey, uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const job = await waitTerminal(sc, jobId)
  assert.equal(job.status, 'succeeded', JSON.stringify(job))
  assert.ok(job.output)
  return { sc, jobId, output: job.output as Record<string, unknown> }
}

async function issueLinkAs(cookie: string, sc: StudioScenario, jobId: string): Promise<Link> {
  const response = await requestAs(cookie, 'POST', `${harness().jobPath(sc)}/${jobId}/preview-links`)
  assert.equal(response.status, 200, response.text)
  const link = (response.body as { link: Record<string, unknown> }).link
  const expiresAt = String(link.expiresAt)
  return {
    token: String(link.token),
    expiresAt,
    expiresAtMs: Date.parse(expiresAt),
    issuedAt: String(link.issuedAt),
  }
}

const deniedRequests: { path: string; method: 'GET' | 'POST'; body?: unknown }[] = [
  { path: '/preview-links', method: 'POST' },
  { path: '/preview-links/refresh', method: 'POST' },
  { path: '/preview-revoke', method: 'POST' },
  { path: '', method: 'GET' },
  { path: '/events', method: 'GET' },
  { path: '/cancel', method: 'POST' },
  { path: '/authorization', method: 'POST', body: { authorizationExpiresAt: futureIso() } },
]

async function assertDeniedAfterRevoke(
  sc: StudioScenario,
  cookie: string,
  jobId: string,
  baselineExecutions: number,
  readEvents: boolean,
): Promise<void> {
  const base = `${harness().jobPath(sc)}/${jobId}`
  const eventsBefore = readEvents ? await eventsOf(sc, jobId) : null
  for (const entry of deniedRequests) {
    const response = await requestAs(cookie, entry.method, `${base}${entry.path}`, entry.body)
    assert.equal(response.status, 403, `${entry.method} ${entry.path}: ${response.text}`)
    assert.equal((response.body as { code?: string }).code, 'WORKBENCH_FORBIDDEN')
  }
  const streamStatus = await streamDeniedStatus(cookie, `${base}/events/stream`)
  assert.equal(streamStatus, 403)
  assert.equal(harness().platform.executions.size, baselineExecutions)
  if (eventsBefore !== null) {
    const eventsAfter = await eventsOf(sc, jobId)
    assert.deepEqual(eventsAfter, eventsBefore)
  }
}

async function checkInsideWindow(
  sc: StudioScenario,
  cookie: string,
  jobId: string,
  link: Link,
  output: Record<string, unknown>,
): Promise<ReadTiming> {
  const path = `${harness().jobPath(sc)}/${jobId}/preview/${link.token}`
  const range = await harness().rawGet(sc, path, { Range: 'bytes=0-99' }, cookie)
  assert.equal(range.status, 206, range.bytes.toString('utf8').slice(0, 200))
  assert.equal(range.contentType, 'image/jpeg')
  assert.equal(range.headers.get('cache-control'), 'no-store')
  assert.equal(range.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(range.bytes.length, 100)
  const full = await harness().rawGet(sc, path, {}, cookie)
  assert.equal(full.status, 200, full.bytes.toString('utf8').slice(0, 200))
  assert.equal(full.contentType, 'image/jpeg')
  assert.equal(full.headers.get('cache-control'), 'no-store')
  assert.equal(sha256Hex(full.bytes), String(output.sha256))
  const lastReadableAt = Date.now()
  assert.ok(lastReadableAt < link.expiresAtMs, '撤权后窗口内读取应发生在原过期时间之前')
  return {
    lastReadableAt,
    downloaded: full.bytes,
    headers: {
      rangeStatus: String(range.status),
      rangeContentType: range.contentType,
      cacheControl: String(range.headers.get('cache-control')),
      fullStatus: String(full.status),
      sha256: sha256Hex(full.bytes),
      byteSize: String(full.bytes.length),
    },
  }
}

async function assertResidualAudit(sc: StudioScenario, jobId: string, memberId: string, link: Link) {
  const events = await eventsOf(sc, jobId)
  const residual = events.filter((event) => event.type === 'frame.preview_residual_read')
  assert.ok(residual.length >= 2, JSON.stringify(events.map((event) => event.type)))
  const latest = residual.at(-1)!
  assert.equal(latest.payload.actorId, memberId)
  assert.equal(latest.payload.tokenExpiresAt, link.expiresAt)
  assert.equal(latest.payload.residual, true)
  const readAt = Date.parse(String(latest.payload.readAt))
  assert.ok(readAt >= Date.parse(link.issuedAt) && readAt <= link.expiresAtMs)
  const serialized = JSON.stringify(residual)
  assert.equal(serialized.includes(link.token), false)
  assert.equal(serialized.includes(link.token.split('.')[1] ?? ''), false)
}

type ExpiredBoundaryInput = {
  readonly sc: StudioScenario
  readonly cookie: string
  readonly jobId: string
  readonly link: Link
  readonly output: Record<string, unknown>
  readonly downloaded: Buffer
}

async function checkExpiredBoundary(input: ExpiredBoundaryInput) {
  const { sc, cookie, jobId, link, output, downloaded } = input
  const waitMs = link.expiresAtMs - Date.now() + 80
  if (waitMs > 0) await delay(waitMs)
  const objectVersion = String(output.objectVersion)
  const requestsBefore = harness().platform.assets.requestsFor(objectVersion).length
  const path = `${harness().jobPath(sc)}/${jobId}/preview/${link.token}`
  const expiredAt = Date.now()
  const get = await harness().rawGet(sc, path, {}, cookie)
  assert.equal(get.status, 410, get.bytes.toString('utf8').slice(0, 200))
  assert.equal(JSON.parse(get.bytes.toString('utf8')).code, 'PREVIEW_LINK_EXPIRED')
  assert.equal(get.bytes.includes(Buffer.from([0xff, 0xd8, 0xff])), false)
  const range = await harness().rawGet(sc, path, { Range: 'bytes=0-99' }, cookie)
  assert.equal(range.status, 410, range.bytes.toString('utf8').slice(0, 200))
  assert.equal(JSON.parse(range.bytes.toString('utf8')).code, 'PREVIEW_LINK_EXPIRED')
  const repeat = await harness().rawGet(sc, path, {}, cookie)
  assert.equal(repeat.status, 410)
  const requestsAfter = harness().platform.assets.requestsFor(objectVersion).length
  assert.equal(requestsAfter, requestsBefore)
  assert.equal(sha256Hex(downloaded), String(output.sha256))
  return { expiredAt, requestsBefore, requestsAfter }
}

function logRecord(record: Record<string, unknown>): void {
  console.log('FRAME05_REVOCATION_RECORD', JSON.stringify(record))
}

async function memberRevocationFlow(): Promise<void> {
  const { sc, jobId, output } = await prepareSucceededJob('access-revoke-member', 'revoke-member-job')
  const baselineExecutions = harness().platform.executions.size
  const email = `revoke-member-${Date.now()}@example.test`
  const member = await addStudioMember(harness(), sc, email, 'member')
  const link = await issueLinkAs(member.cookie, sc, jobId)
  assert.ok(link.expiresAtMs - Date.parse(link.issuedAt) <= 2_000)
  const revokeAt = Date.now()
  await removeStudioMember(harness(), sc, member.userId)
  await assertDeniedAfterRevoke(sc, member.cookie, jobId, baselineExecutions, true)
  const ownerUsingToken = await harness().rawGet(
    sc,
    `${harness().jobPath(sc)}/${jobId}/preview/${link.token}`,
  )
  assert.equal(ownerUsingToken.status, 403)
  assert.equal(ownerUsingToken.bytes.includes(Buffer.from([0xff, 0xd8, 0xff])), false)
  const inside = await checkInsideWindow(sc, member.cookie, jobId, link, output)
  await assertResidualAudit(sc, jobId, member.userId, link)
  const expired = await checkExpiredBoundary({
    sc,
    cookie: member.cookie,
    jobId,
    link,
    output,
    downloaded: inside.downloaded,
  })
  const reloginCookie = await signInStudioAccount(harness(), email, permissionChangedPassword)
  const afterReloginIssue = await requestAs(
    reloginCookie,
    'POST',
    `${harness().jobPath(sc)}/${jobId}/preview-links`,
  )
  assert.equal(afterReloginIssue.status, 403)
  logRecord({
    kind: 'member_removed',
    issuedAt: link.issuedAt,
    expiresAt: link.expiresAt,
    revokeAt: new Date(revokeAt).toISOString(),
    lastReadableAt: new Date(inside.lastReadableAt).toISOString(),
    residualMs: inside.lastReadableAt - revokeAt,
    lastReadableBeforeExpiryMs: link.expiresAtMs - inside.lastReadableAt,
    expiredCheckAt: new Date(expired.expiredAt).toISOString(),
    headers: inside.headers,
    assetRequestsBeforeExpiryCheck: expired.requestsBefore,
    assetRequestsAfterExpiryCheck: expired.requestsAfter,
  })
}

async function entitlementRevocationFlow(): Promise<void> {
  const { sc, jobId, output } = await prepareSucceededJob(
    'access-revoke-entitlement',
    'revoke-entitlement-job',
  )
  const owner = sc.group.account
  const baselineExecutions = harness().platform.executions.size
  const link = await issueLinkAs(owner.cookie, sc, jobId)
  const revokeAt = Date.now()
  await revokeStudioCyEntitlement(harness(), sc)
  await assertDeniedAfterRevoke(sc, owner.cookie, jobId, baselineExecutions, false)
  const inside = await checkInsideWindow(sc, owner.cookie, jobId, link, output)
  const expired = await checkExpiredBoundary({
    sc,
    cookie: owner.cookie,
    jobId,
    link,
    output,
    downloaded: inside.downloaded,
  })
  logRecord({
    kind: 'cy_entitlement_revoked',
    issuedAt: link.issuedAt,
    expiresAt: link.expiresAt,
    revokeAt: new Date(revokeAt).toISOString(),
    lastReadableAt: new Date(inside.lastReadableAt).toISOString(),
    residualMs: inside.lastReadableAt - revokeAt,
    lastReadableBeforeExpiryMs: link.expiresAtMs - inside.lastReadableAt,
    expiredCheckAt: new Date(expired.expiredAt).toISOString(),
    headers: inside.headers,
    assetRequestsBeforeExpiryCheck: expired.requestsBefore,
    assetRequestsAfterExpiryCheck: expired.requestsAfter,
  })
}

export async function runRevocationHttpFlow(): Promise<void> {
  await memberRevocationFlow()
  await entitlementRevocationFlow()
}
