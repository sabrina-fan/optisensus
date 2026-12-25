import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import {
  configure,
  createJob,
  eventsOf,
  futureIso,
  get,
  harness,
  jobBody,
  sha256Hex,
  usage,
  waitTerminal,
} from './frame-studio-http-helpers.mts'
import { addStudioMember } from './frame-studio-auth-helpers.mts'

type CallOptions = { body?: unknown; headers?: Record<string, string> }

function call(cookie: string, method: 'GET' | 'POST', path: string, options: CallOptions = {}) {
  return createApiClient(harness().base).request(path, {
    method,
    cookie,
    ...(options.body === undefined ? {} : { body: options.body }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
  })
}

async function streamStatus(cookie: string, path: string): Promise<number> {
  try {
    const response = await fetch(`${harness().base}${path}`, {
      headers: cookie.length === 0 ? {} : { Cookie: cookie, Accept: 'text/event-stream' },
      signal: AbortSignal.timeout(1500),
    })
    await response.arrayBuffer()
    return response.status
  } catch {
    return 0
  }
}

function jobPathFor(workspaceId: string, workbench: string, projectId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects/${projectId}/frame-jobs`
}

async function snapshot(sc: StudioScenario, jobId: string) {
  const jobResponse = await get(sc, `${harness().jobPath(sc)}/${jobId}`)
  return {
    job: jobResponse.body,
    events: await eventsOf(sc, jobId),
    usage: await usage().summary(sc, `?taskId=${jobId}`),
    executions: harness().platform.executions.size,
  }
}

async function setupSucceededJob() {
  const sc = await harness().scenario('access-matrix')
  const foreign = await harness().scenario('access-foreign')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const created = await createJob(sc, jobBody('access-base-job', uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const job = await waitTerminal(sc, jobId)
  assert.equal(job.status, 'succeeded', JSON.stringify(job))
  const output = job.output as Record<string, unknown>
  return { sc, foreign, uploaded, jobId, output }
}

const unauthCases: {
  path: (sc: StudioScenario, jobId: string) => string
  method: 'GET' | 'POST'
  body?: 'create' | 'renew' | 'retry'
}[] = [
  { path: (sc) => harness().jobPath(sc), method: 'POST', body: 'create' },
  { path: (sc) => harness().jobPath(sc), method: 'GET' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}`, method: 'GET' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/reconcile`, method: 'POST' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/authorization`, method: 'POST', body: 'renew' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/cancel`, method: 'POST' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/retry`, method: 'POST', body: 'retry' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/events`, method: 'GET' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/preview-links`, method: 'POST' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/preview-links/refresh`, method: 'POST' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/preview-revoke`, method: 'POST' },
  { path: (sc, id) => `${harness().jobPath(sc)}/${id}/preview/fake.token`, method: 'GET' },
]

function bodyFor(kind: 'create' | 'renew' | 'retry' | undefined, uploaded: Record<string, unknown>) {
  if (kind === 'create') return jobBody('access-unauth-create', uploaded as never, 0, 12498)
  if (kind === 'renew') return { authorizationExpiresAt: futureIso() }
  if (kind === 'retry') return { intentKey: 'access-unauth-retry', authorizationExpiresAt: futureIso() }
  return undefined
}

async function assertUnauthMatrix(
  sc: StudioScenario,
  uploaded: Record<string, unknown>,
  jobId: string,
  before: Awaited<ReturnType<typeof snapshot>>,
): Promise<void> {
  for (const entry of unauthCases) {
    const response = await call('', entry.method, entry.path(sc, jobId), {
      body: bodyFor(entry.body, uploaded),
    })
    assert.equal(response.status, 401, `${entry.method} ${entry.path(sc, jobId)}: ${response.text}`)
    assert.equal((response.body as { code?: string }).code, 'SESSION_REQUIRED')
  }
  const stream = await streamStatus('', `${harness().jobPath(sc)}/${jobId}/events/stream`)
  assert.equal(stream, 401)
  assert.deepEqual(await snapshot(sc, jobId), before)
}

async function assertCrossTenantMatrix(
  sc: StudioScenario,
  foreign: StudioScenario,
  uploaded: Record<string, unknown>,
  jobId: string,
  before: Awaited<ReturnType<typeof snapshot>>,
): Promise<void> {
  const base = `${harness().jobPath(sc)}/${jobId}`
  const cases = [
    { path: harness().jobPath(sc), method: 'GET' as const },
    { path: base, method: 'GET' as const },
    { path: `${base}/events`, method: 'GET' as const },
    { path: `${base}/reconcile`, method: 'POST' as const },
    { path: `${base}/cancel`, method: 'POST' as const },
    { path: `${base}/preview-links`, method: 'POST' as const },
    { path: `${base}/preview-links/refresh`, method: 'POST' as const },
    { path: `${base}/preview-revoke`, method: 'POST' as const },
  ]
  const forbiddenSecrets = [sc.group.workspaceId, sc.project.id, sc.group.namespace, jobId]
  for (const entry of cases) {
    const response = await call(foreign.group.account.cookie, entry.method, entry.path)
    assert.equal(response.status, 403, `${entry.method} ${entry.path}: ${response.text}`)
    assert.equal((response.body as { code?: string }).code, 'WORKBENCH_FORBIDDEN')
    for (const secret of forbiddenSecrets) assert.equal(response.text.includes(secret), false)
  }
  const create = await call(foreign.group.account.cookie, 'POST', harness().jobPath(sc), {
    body: jobBody('access-foreign-create', uploaded as never, 0, 12498),
  })
  assert.equal(create.status, 403, create.text)
  assert.equal(create.text.includes(sc.group.namespace), false)
  const stream = await streamStatus(foreign.group.account.cookie, `${base}/events/stream`)
  assert.equal(stream, 403)
  const fakeToken = await call(foreign.group.account.cookie, 'GET', `${base}/preview/fake.token`)
  assert.equal(fakeToken.status, 403)
  assert.equal((fakeToken.body as { code?: string }).code, 'PREVIEW_LINK_INVALID')
  assert.deepEqual(await snapshot(sc, jobId), before)
}

function spoofHeaders(sc: StudioScenario): Record<string, string> {
  return {
    'X-Workspace-Id': sc.group.workspaceId,
    'X-Project-Id': sc.project.id,
    'X-Actor-Id': sc.group.account.userId,
    'X-Owner-Namespace': sc.group.namespace,
    'X-Tenant-Id': sc.group.workspaceId,
    'X-Optisensus-Environment': 'production',
  }
}

async function assertForgedHeadersIgnored(
  sc: StudioScenario,
  foreign: StudioScenario,
  uploaded: Record<string, unknown>,
  jobId: string,
  before: Awaited<ReturnType<typeof snapshot>>,
): Promise<void> {
  const base = `${harness().jobPath(sc)}/${jobId}`
  const headers = spoofHeaders(sc)
  const attempts = [
    await call(foreign.group.account.cookie, 'GET', base, { headers }),
    await call(foreign.group.account.cookie, 'POST', `${base}/cancel`, { headers }),
    await call(foreign.group.account.cookie, 'POST', harness().jobPath(sc), {
      headers,
      body: jobBody('access-spoof-create', uploaded as never, 0, 12498),
    }),
  ]
  for (const response of attempts) {
    assert.equal(response.status, 403, response.text)
    assert.equal(response.text.includes(sc.group.namespace), false)
  }
  assert.deepEqual(await snapshot(sc, jobId), before)
}

async function assertForgedBodyRejected(
  sc: StudioScenario,
  uploaded: Record<string, unknown>,
  jobId: string,
  before: Awaited<ReturnType<typeof snapshot>>,
): Promise<void> {
  const base = `${harness().jobPath(sc)}/${jobId}`
  const forged = {
    workspaceId: sc.group.workspaceId,
    projectId: sc.project.id,
    ownerNamespace: sc.group.namespace,
    actorId: 'forged-actor',
  }
  const create = await call(sc.group.account.cookie, 'POST', harness().jobPath(sc), {
    body: { ...jobBody('access-forged-body', uploaded as never, 0, 12498), ...forged },
  })
  assert.equal(create.status, 400, create.text)
  assert.equal((create.body as { code?: string }).code, 'INVALID_INPUT')
  const renew = await call(sc.group.account.cookie, 'POST', `${base}/authorization`, {
    body: { authorizationExpiresAt: futureIso(), ...forged },
  })
  assert.equal(renew.status, 400, renew.text)
  assert.equal((renew.body as { code?: string }).code, 'INVALID_INPUT')
  const retry = await call(sc.group.account.cookie, 'POST', `${base}/retry`, {
    body: { intentKey: 'access-forged-retry', authorizationExpiresAt: futureIso(), ...forged },
  })
  assert.equal(retry.status, 400, retry.text)
  assert.equal((retry.body as { code?: string }).code, 'INVALID_INPUT')
  assert.deepEqual(await snapshot(sc, jobId), before)
}

async function assertRouteIsolation(
  sc: StudioScenario,
  foreign: StudioScenario,
  uploaded: Record<string, unknown>,
  jobId: string,
  before: Awaited<ReturnType<typeof snapshot>>,
): Promise<void> {
  const cookie = sc.group.account.cookie
  const crossWorkbench = jobPathFor(sc.group.workspaceId, 'ic', sc.project.id)
  const wrongWorkbench = await call(cookie, 'GET', `${crossWorkbench}/${jobId}`)
  assert.equal(wrongWorkbench.status, 403, wrongWorkbench.text)
  assert.equal((wrongWorkbench.body as { code?: string }).code, 'WORKBENCH_FORBIDDEN')
  const foreignProject = jobPathFor(sc.group.workspaceId, sc.group.workbench, foreign.project.id)
  const existingProject = await call(cookie, 'GET', `${foreignProject}/${jobId}`)
  const missingProject = await call(
    cookie,
    'GET',
    `${jobPathFor(sc.group.workspaceId, sc.group.workbench, 'prj_missing')}/${jobId}`,
  )
  assert.equal(existingProject.status, 403, existingProject.text)
  assert.equal((existingProject.body as { code?: string }).code, 'PROJECT_FORBIDDEN')
  assert.equal(existingProject.text, missingProject.text)
  const crossCreate = await call(cookie, 'POST', foreignProject, {
    body: jobBody('access-cross-project', uploaded as never, 0, 12498),
  })
  assert.equal(crossCreate.status, 403, crossCreate.text)
  const foreignWorkspace = jobPathFor(foreign.group.workspaceId, foreign.group.workbench, foreign.project.id)
  const existingWorkspace = await call(cookie, 'GET', `${foreignWorkspace}/${jobId}`)
  const missingWorkspace = await call(
    cookie,
    'GET',
    `${jobPathFor('ws_missing', foreign.group.workbench, foreign.project.id)}/${jobId}`,
  )
  assert.equal(existingWorkspace.status, 403, existingWorkspace.text)
  assert.equal((existingWorkspace.body as { code?: string }).code, 'WORKBENCH_FORBIDDEN')
  assert.equal(existingWorkspace.text, missingWorkspace.text)
  assert.deepEqual(await snapshot(sc, jobId), before)
}

async function assertPreviewActorBinding(
  sc: StudioScenario,
  foreign: StudioScenario,
  jobId: string,
  output: Record<string, unknown>,
): Promise<void> {
  const base = `${harness().jobPath(sc)}/${jobId}`
  const issued = await call(sc.group.account.cookie, 'POST', `${base}/preview-links`)
  assert.equal(issued.status, 200, issued.text)
  const token = String((issued.body as { link: { token: string } }).link.token)
  const invalid = await call(foreign.group.account.cookie, 'GET', `${base}/preview/fake.token`)
  const valid = await call(foreign.group.account.cookie, 'GET', `${base}/preview/${token}`)
  assert.equal(valid.status, 403, valid.text)
  assert.equal(valid.text, invalid.text)
  assert.equal(valid.bytes.includes(Buffer.from([0xff, 0xd8, 0xff])), false)
  const owner = await harness().rawGet(sc, `${base}/preview/${token}`)
  assert.equal(owner.status, 200, owner.bytes.toString('utf8').slice(0, 200))
  assert.equal(sha256Hex(owner.bytes), String(output.sha256))
}

async function assertMemberAccess(
  sc: StudioScenario,
  jobId: string,
  output: Record<string, unknown>,
): Promise<void> {
  const member = await addStudioMember(harness(), sc, `access-member-${Date.now()}@example.test`, 'member')
  const base = `${harness().jobPath(sc)}/${jobId}`
  const list = await call(member.cookie, 'GET', harness().jobPath(sc))
  assert.equal(list.status, 200, list.text)
  const listed = (list.body as { jobs: { jobId: string }[] }).jobs
  assert.ok(listed.some((job) => job.jobId === jobId))
  const jobResponse = await call(member.cookie, 'GET', base)
  assert.equal(jobResponse.status, 200, jobResponse.text)
  const events = await eventsOf(sc, jobId)
  const deniedRetry = await call(member.cookie, 'POST', `${base}/retry`, {
    body: { intentKey: `member-retry-${Date.now()}`, authorizationExpiresAt: futureIso() },
  })
  assert.equal(deniedRetry.status, 403, deniedRetry.text)
  assert.equal((deniedRetry.body as { code?: string }).code, 'TASK_ACTION_FORBIDDEN')
  assert.deepEqual(await eventsOf(sc, jobId), events)
  const reconciled = await call(member.cookie, 'POST', `${base}/reconcile`)
  assert.equal(reconciled.status, 200, reconciled.text)
  const issued = await call(member.cookie, 'POST', `${base}/preview-links`)
  assert.equal(issued.status, 200, issued.text)
  const token = String((issued.body as { link: { token: string } }).link.token)
  const read = await harness().rawGet(sc, `${base}/preview/${token}`, {}, member.cookie)
  assert.equal(read.status, 200, read.bytes.toString('utf8').slice(0, 200))
  assert.equal(sha256Hex(read.bytes), String(output.sha256))
}

async function assertViewerReadOnly(sc: StudioScenario, jobId: string, output: Record<string, unknown>) {
  const viewer = await addStudioMember(harness(), sc, `access-viewer-${Date.now()}@example.test`, 'viewer')
  const base = `${harness().jobPath(sc)}/${jobId}`
  const list = await call(viewer.cookie, 'GET', harness().jobPath(sc))
  assert.equal(list.status, 200, list.text)
  const jobResponse = await call(viewer.cookie, 'GET', base)
  assert.equal(jobResponse.status, 200, jobResponse.text)
  const eventsResponse = await call(viewer.cookie, 'GET', `${base}/events`)
  assert.equal(eventsResponse.status, 200, eventsResponse.text)
  const issued = await call(viewer.cookie, 'POST', `${base}/preview-links`)
  assert.equal(issued.status, 200, issued.text)
  const token = String((issued.body as { link: { token: string } }).link.token)
  const read = await harness().rawGet(sc, `${base}/preview/${token}`, {}, viewer.cookie)
  assert.equal(read.status, 200, read.bytes.toString('utf8').slice(0, 200))
  assert.equal(sha256Hex(read.bytes), String(output.sha256))
  const before = await snapshot(sc, jobId)
  const denied = [
    { path: `${base}/cancel`, method: 'POST' as const },
    { path: `${base}/reconcile`, method: 'POST' as const },
    { path: `${base}/authorization`, method: 'POST' as const, body: { authorizationExpiresAt: futureIso() } },
    {
      path: `${base}/retry`,
      method: 'POST' as const,
      body: { intentKey: 'viewer-retry', authorizationExpiresAt: futureIso() },
    },
    { path: `${base}/preview-revoke`, method: 'POST' as const },
  ]
  for (const entry of denied) {
    const response = await call(viewer.cookie, entry.method, entry.path, { body: entry.body })
    assert.equal(response.status, 403, response.text)
    assert.equal((response.body as { code?: string }).code, 'ROLE_FORBIDDEN')
  }
  assert.deepEqual(await snapshot(sc, jobId), before)
}

export async function runAccessHttpFlow(): Promise<void> {
  const { sc, foreign, uploaded, jobId, output } = await setupSucceededJob()
  const before = await snapshot(sc, jobId)
  await assertUnauthMatrix(sc, uploaded as Record<string, unknown>, jobId, before)
  await assertCrossTenantMatrix(sc, foreign, uploaded as Record<string, unknown>, jobId, before)
  await assertForgedHeadersIgnored(sc, foreign, uploaded as Record<string, unknown>, jobId, before)
  await assertForgedBodyRejected(sc, uploaded as Record<string, unknown>, jobId, before)
  await assertRouteIsolation(sc, foreign, uploaded as Record<string, unknown>, jobId, before)
  await assertPreviewActorBinding(sc, foreign, jobId, output)
  await assertMemberAccess(sc, jobId, output)
  await assertViewerReadOnly(sc, jobId, output)
}
