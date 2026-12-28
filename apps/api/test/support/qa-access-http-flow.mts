import assert from 'node:assert/strict'
import type { MultiStudioScenario, StudioScenario, StudioWorkbench } from './frame-studio-http-harness.mts'
import {
  assetsPath,
  configure,
  createJob,
  eventsOf,
  futureIso,
  harness,
  jobBody,
  sha256Hex,
  usage,
  waitForStudioExpiry,
  waitTerminal,
} from './frame-studio-http-helpers.mts'
import { projectForbiddenBody } from './permissions-http-flow.mts'
import { harnessAdminRequest } from './platform-admin-http.mts'
import {
  assertNoForbiddenLeak,
  assertWorkbenchForbidden,
  forbiddenSecrets,
  jobBase,
  projectDetailPath,
  projectsPath,
  request,
  SAME_ASSET,
  SAME_INTENT,
  SAME_PROJECT,
  streamStatus,
  type ActorKey,
  type Method,
  type ScopeEntry,
} from './qa-access-http-support.mts'

async function prepareScope(
  owner: ActorKey,
  workbench: StudioWorkbench,
  sc: StudioScenario,
): Promise<ScopeEntry> {
  await configure(sc)
  const uploaded = await harness().uploadSource(sc, harness().clip, {
    fileName: `${SAME_ASSET}.mp4`,
    assetName: SAME_ASSET,
  })
  const created = await createJob(sc, jobBody(SAME_INTENT, uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const job = await waitTerminal(sc, jobId)
  assert.equal(job.status, 'succeeded', JSON.stringify(job))
  return { owner, workbench, sc, jobId, job, uploaded }
}

async function prepareAllScopes(): Promise<{
  entries: ScopeEntry[]
  multi: MultiStudioScenario
}> {
  const ic = await harness().scenarioWith('qa-access-ic', 'ic', SAME_PROJECT)
  const cy = await harness().scenarioWith('qa-access-cy', 'cy', SAME_PROJECT)
  const jm = await harness().scenarioWith('qa-access-jm', 'jm', SAME_PROJECT)
  const multi = await harness().multiScenario('qa-access-multi', SAME_PROJECT)
  const entries = await Promise.all([
    prepareScope('ic', 'ic', ic),
    prepareScope('cy', 'cy', cy),
    prepareScope('jm', 'jm', jm),
    prepareScope('multi', 'ic', multi.ic),
    prepareScope('multi', 'cy', multi.cy),
    prepareScope('multi', 'jm', multi.jm),
  ])
  return { entries, multi }
}

function assertDistinct(label: string, values: readonly string[]): void {
  assert.equal(new Set(values).size, values.length, `${label} 应彼此独立: ${values.join(', ')}`)
}

async function assertSameNameResources(entry: ScopeEntry): Promise<void> {
  const { sc, uploaded, jobId } = entry
  const cookie = sc.group.account.cookie
  const projects = await request(cookie, 'GET', projectsPath(sc))
  assert.equal(projects.status, 200, projects.text)
  const projectList = (projects.body as { projects: { id: string; name: string }[] }).projects
  assert.deepEqual(
    projectList.map((item) => item.id),
    [sc.project.id],
  )
  assert.equal(projectList[0]?.name, SAME_PROJECT)
  const detail = await request(cookie, 'GET', projectDetailPath(sc))
  assert.equal(detail.status, 200, detail.text)
  assert.equal((detail.body as { project: { name: string } }).project.name, SAME_PROJECT)
  const assets = await request(cookie, 'GET', assetsPath(sc))
  assert.equal(assets.status, 200, assets.text)
  const assetList = (assets.body as { assets: { id: string; name: string }[] }).assets
  assert.deepEqual(assetList.map((item) => item.id).sort(), [uploaded.assetId, `ast_${jobId}`].sort())
  assert.equal(assetList.find((item) => item.id === uploaded.assetId)?.name, SAME_ASSET)
  const jobs = await request(cookie, 'GET', harness().jobPath(sc))
  assert.equal(jobs.status, 200, jobs.text)
  const jobList = (jobs.body as { jobs: { jobId: string }[] }).jobs
  assert.deepEqual(
    jobList.map((item) => item.jobId),
    [jobId],
  )
}

async function assertUsageIsolation(entries: readonly ScopeEntry[]): Promise<void> {
  const allTasks = entries.map((entry) => entry.jobId)
  for (const entry of entries) {
    const summary = await usage().summary(entry.sc)
    assert.ok(
      summary.ledgerEntries.some((item) => item.taskId === entry.jobId),
      `缺少本工作台账本 ${entry.jobId}`,
    )
    const serialized = JSON.stringify(summary)
    for (const taskId of allTasks) {
      if (taskId !== entry.jobId) {
        assert.equal(serialized.includes(taskId), false, `账本串入其他任务 ${taskId}`)
      }
    }
  }
}

async function assertSameNameIndependence(entries: readonly ScopeEntry[]): Promise<void> {
  assertDistinct(
    '项目标识',
    entries.map((entry) => entry.sc.project.id),
  )
  assertDistinct(
    '素材标识',
    entries.map((entry) => entry.uploaded.assetId),
  )
  assertDistinct(
    '任务标识',
    entries.map((entry) => entry.jobId),
  )
  assertDistinct(
    '命名空间',
    entries.map((entry) => entry.sc.group.namespace),
  )
  assertDistinct(
    '工作空间',
    [...new Set(entries.map((entry) => entry.owner))].map(
      (owner) => entries.find((entry) => entry.owner === owner)!.sc.group.workspaceId,
    ),
  )
  for (const entry of entries) await assertSameNameResources(entry)
  await assertUsageIsolation(entries)
}

async function assertUnauthMatrix(entry: ScopeEntry): Promise<void> {
  const { sc, jobId, uploaded } = entry
  const base = jobBase(sc, jobId)
  const issued = await request(sc.group.account.cookie, 'POST', `${base}/preview-links`)
  assert.equal(issued.status, 200, issued.text)
  const token = String((issued.body as { link: { token: string } }).link.token)
  const cases: { method: Method; path: string; body?: unknown }[] = [
    { method: 'GET', path: projectsPath(sc) },
    { method: 'GET', path: projectDetailPath(sc) },
    { method: 'GET', path: assetsPath(sc) },
    { method: 'GET', path: `${assetsPath(sc)}/${uploaded.assetId}` },
    {
      method: 'POST',
      path: `${assetsPath(sc)}/${uploaded.assetId}/versions/${uploaded.version.versionId}/read-grants`,
      body: { purpose: 'preview' },
    },
    { method: 'GET', path: harness().jobPath(sc) },
    { method: 'GET', path: base },
    { method: 'GET', path: `${base}/events` },
    { method: 'POST', path: `${base}/cancel` },
    { method: 'POST', path: `${base}/preview-links` },
    { method: 'GET', path: `${base}/preview/${token}` },
  ]
  const eventsBefore = await eventsOf(sc, jobId)
  const executionsBefore = harness().platform.executions.size
  for (const item of cases) {
    const response = await request('', item.method, item.path, item.body)
    assert.equal(response.status, 401, `${item.method} ${item.path}: ${response.text}`)
    assert.equal((response.body as { code?: string }).code, 'SESSION_REQUIRED')
  }
  assert.equal(await streamStatus('', `${base}/events/stream`), 401)
  assert.deepEqual(await eventsOf(sc, jobId), eventsBefore)
  assert.equal(harness().platform.executions.size, executionsBefore)
}

async function assertForeignPreviewDenied(
  entry: ScopeEntry,
  token: string,
  actors: Readonly<Record<ActorKey, string>>,
): Promise<void> {
  const { sc, jobId } = entry
  const base = jobBase(sc, jobId)
  const fake = await request(sc.group.account.cookie, 'GET', `${base}/preview/fake.token`)
  for (const [actor, cookie] of Object.entries(actors) as [ActorKey, string][]) {
    if (actor === entry.owner) continue
    const response = await request(cookie, 'GET', `${base}/preview/${token}`)
    assert.equal(response.status, 403, `${actor} 下载 ${entry.jobId}: ${response.text}`)
    assert.equal((response.body as { code?: string }).code, 'PREVIEW_LINK_INVALID')
    assert.equal(response.text, fake.text)
    assert.equal(response.bytes.includes(Buffer.from([0xff, 0xd8, 0xff])), false)
    assertNoForbiddenLeak(`${actor} 下载`, response, forbiddenSecrets(entry))
  }
}

async function assertForeignJobDenied(entry: ScopeEntry, actor: ActorKey, cookie: string): Promise<void> {
  const { sc, jobId, uploaded } = entry
  const base = jobBase(sc, jobId)
  const secrets = forbiddenSecrets(entry)
  const cases: { method: Method; path: string; body?: unknown }[] = [
    { method: 'GET', path: projectDetailPath(sc) },
    { method: 'GET', path: assetsPath(sc) },
    { method: 'GET', path: `${assetsPath(sc)}/${uploaded.assetId}` },
    {
      method: 'POST',
      path: `${assetsPath(sc)}/${uploaded.assetId}/versions/${uploaded.version.versionId}/read-grants`,
      body: { purpose: 'preview' },
    },
    { method: 'GET', path: harness().jobPath(sc) },
    { method: 'GET', path: base },
    { method: 'GET', path: `${base}/events` },
    { method: 'POST', path: `${base}/cancel` },
    { method: 'POST', path: `${base}/preview-links` },
    { method: 'POST', path: `${base}/authorization`, body: { authorizationExpiresAt: futureIso() } },
  ]
  for (const item of cases) {
    const response = await request(cookie, item.method, item.path, item.body)
    assertWorkbenchForbidden(`${actor} ${item.method} ${item.path}`, response, secrets)
  }
  assert.equal(await streamStatus(cookie, `${base}/events/stream`), 403)
}

async function assertForeignMatrix(
  entries: readonly ScopeEntry[],
  actors: Readonly<Record<ActorKey, string>>,
): Promise<void> {
  const executionsBefore = harness().platform.executions.size
  for (const entry of entries) {
    const issued = await request(
      entry.sc.group.account.cookie,
      'POST',
      `${jobBase(entry.sc, entry.jobId)}/preview-links`,
    )
    assert.equal(issued.status, 200, issued.text)
    const token = String((issued.body as { link: { token: string } }).link.token)
    const eventsBefore = await eventsOf(entry.sc, entry.jobId)
    await assertForeignPreviewDenied(entry, token, actors)
    const owner = await harness().rawGet(entry.sc, `${jobBase(entry.sc, entry.jobId)}/preview/${token}`)
    assert.equal(owner.status, 200, owner.bytes.toString('utf8').slice(0, 200))
    const output = entry.job.output as Record<string, unknown>
    assert.equal(sha256Hex(owner.bytes), String(output.sha256))
    for (const [actor, cookie] of Object.entries(actors) as [ActorKey, string][]) {
      if (actor === entry.owner) continue
      await assertForeignJobDenied(entry, actor, cookie)
    }
    assert.deepEqual(await eventsOf(entry.sc, entry.jobId), eventsBefore)
  }
  assert.equal(harness().platform.executions.size, executionsBefore)
}

async function assertMultiCrossWorkbenchDenied(multi: MultiStudioScenario): Promise<void> {
  const cookie = multi.cy.group.account.cookie
  const foreignProject = await request(cookie, 'GET', `${projectsPath(multi.cy)}/${multi.ic.project.id}`)
  const missingProject = await request(cookie, 'GET', `${projectsPath(multi.cy)}/prj_qa_missing`)
  assert.equal(foreignProject.status, 403, foreignProject.text)
  assert.deepEqual(foreignProject.body, projectForbiddenBody)
  assert.equal(foreignProject.text, missingProject.text)
  const foreignAssets = await request(
    cookie,
    'GET',
    `${projectsPath(multi.cy)}/${multi.ic.project.id}/assets`,
  )
  assert.equal(foreignAssets.status, 403, foreignAssets.text)
  assert.deepEqual(foreignAssets.body, projectForbiddenBody)
  assert.equal(foreignAssets.text, missingProject.text)
  const foreignJob = await request(
    cookie,
    'GET',
    `${harness().jobPath({ ...multi.cy, project: multi.ic.project })}/fake-job`,
  )
  assert.equal(foreignJob.status, 403, foreignJob.text)
  assert.deepEqual(foreignJob.body, projectForbiddenBody)
  assert.equal(foreignJob.text, missingProject.text)
}

async function assertDeniedAfterMultiRevocation(
  entry: ScopeEntry,
  multi: MultiStudioScenario,
): Promise<void> {
  const { sc, jobId, uploaded } = entry
  const base = jobBase(sc, jobId)
  const cookie = sc.group.account.cookie
  const denied: { method: Method; path: string; body?: unknown }[] = [
    { method: 'GET', path: projectsPath(sc) },
    { method: 'GET', path: projectDetailPath(sc) },
    { method: 'GET', path: assetsPath(sc) },
    { method: 'GET', path: `${assetsPath(sc)}/${uploaded.assetId}` },
    { method: 'GET', path: harness().jobPath(sc) },
    { method: 'GET', path: base },
    { method: 'GET', path: `${base}/events` },
    { method: 'POST', path: `${base}/cancel` },
    { method: 'POST', path: `${base}/preview-links` },
    { method: 'POST', path: `${base}/preview-links/refresh` },
    { method: 'POST', path: `${base}/preview-revoke` },
    { method: 'POST', path: `${base}/authorization`, body: { authorizationExpiresAt: futureIso() } },
  ]
  for (const item of denied) {
    const response = await request(cookie, item.method, item.path, item.body)
    assertWorkbenchForbidden(`撤权后 ${item.method} ${item.path}`, response, forbiddenSecrets(entry))
  }
  assert.equal(await streamStatus(cookie, `${base}/events/stream`), 403)
  for (const workbench of ['ic', 'jm'] as const) {
    const other = multi[workbench]
    const projects = await request(cookie, 'GET', projectsPath(other))
    assert.equal(projects.status, 200, projects.text)
    const assets = await request(cookie, 'GET', assetsPath(other))
    assert.equal(assets.status, 200, assets.text)
  }
}

async function closeStudioOpening(sc: StudioScenario, workbench: StudioWorkbench): Promise<void> {
  const workspaceId = sc.group.workspaceId
  const state = await harnessAdminRequest(harness(), `/v1/workspaces/${workspaceId}/roles`)
  assert.equal(state.status, 200, state.text)
  const openings = (state.body as { workbenches: { workbench: string; entitlementId: string }[] }).workbenches
  const opening = openings.find((item) => item.workbench === workbench)
  assert.ok(opening, `工作台未开通: ${workbench}`)
  const revoked = await harnessAdminRequest(harness(), `/v1/workspaces/${workspaceId}/roles/opening`, {
    method: 'POST',
    body: { workbench, entitlementId: opening.entitlementId },
  })
  assert.equal(revoked.status, 200, revoked.text)
}

async function assertMultiRevocation(entry: ScopeEntry, multi: MultiStudioScenario): Promise<void> {
  const { sc, jobId, job } = entry
  const cookie = sc.group.account.cookie
  const base = jobBase(sc, jobId)
  const issued = await request(cookie, 'POST', `${base}/preview-links`)
  assert.equal(issued.status, 200, issued.text)
  const link = (issued.body as { link: { token: string; issuedAt: string; expiresAt: string } }).link
  const expiresAtMs = Date.parse(link.expiresAt)
  const issuedAtMs = Date.parse(link.issuedAt)
  assert.equal(expiresAtMs - issuedAtMs, 2_000)
  const output = job.output as Record<string, unknown>
  const objectVersion = String(output.objectVersion)
  const baselineExecutions = harness().platform.executions.size
  const revokeAt = Date.now()
  await closeStudioOpening(sc, 'cy')
  const path = `${base}/preview/${link.token}`
  const full = await harness().rawGet(sc, path, {}, cookie)
  assert.equal(full.status, 200, full.bytes.toString('utf8').slice(0, 200))
  const lastReadableAt = Date.now()
  assert.equal(sha256Hex(full.bytes), String(output.sha256))
  assert.ok(lastReadableAt < expiresAtMs, '撤权后窗口内读取应发生在原过期时间之前')
  const range = await harness().rawGet(sc, path, { Range: 'bytes=0-99' }, cookie)
  assert.equal(range.status, 206, range.bytes.toString('utf8').slice(0, 200))
  assert.equal(range.bytes.length, 100)
  assert.equal(harness().platform.executions.size, baselineExecutions)
  await assertDeniedAfterMultiRevocation(entry, multi)
  await waitForStudioExpiry(link.expiresAt)
  const requestsBefore = harness().platform.assets.requestsFor(objectVersion).length
  const expired = await harness().rawGet(sc, path, {}, cookie)
  assert.equal(expired.status, 410, '撤权后原预览链接到期必须拒绝读取')
  const expiredBody: unknown = JSON.parse(expired.bytes.toString('utf8'))
  assert.partialDeepStrictEqual(expiredBody, { code: 'PREVIEW_LINK_EXPIRED' })
  assert.equal(expired.bytes.includes(Buffer.from([0xff, 0xd8, 0xff])), false)
  const expiredRange = await harness().rawGet(sc, path, { Range: 'bytes=0-99' }, cookie)
  assert.equal(expiredRange.status, 410)
  const expiredRangeBody: unknown = JSON.parse(expiredRange.bytes.toString('utf8'))
  assert.partialDeepStrictEqual(expiredRangeBody, { code: 'PREVIEW_LINK_EXPIRED' })
  assert.equal(harness().platform.executions.size, baselineExecutions)
  const requestsAfter = harness().platform.assets.requestsFor(objectVersion).length
  assert.equal(requestsAfter, requestsBefore)
  console.log(
    'QA_ACCESS_REVOCATION_RECORD',
    JSON.stringify({
      issuedAt: new Date(issuedAtMs).toISOString(),
      expiresAt: link.expiresAt,
      revokeAt: new Date(revokeAt).toISOString(),
      lastReadableAt: new Date(lastReadableAt).toISOString(),
      lastReadableBeforeExpiryMs: expiresAtMs - lastReadableAt,
      residualAfterRevokeMs: lastReadableAt - revokeAt,
      assetRequestsBeforeExpiryCheck: requestsBefore,
      assetRequestsAfterExpiryCheck: requestsAfter,
      icJmStillReadable: true,
    }),
  )
}

export async function runQaAccessHttpFlow(): Promise<void> {
  const { entries, multi } = await prepareAllScopes()
  await assertSameNameIndependence(entries)
  const actors: Record<ActorKey, string> = {
    ic: entries[0]!.sc.group.account.cookie,
    cy: entries[1]!.sc.group.account.cookie,
    jm: entries[2]!.sc.group.account.cookie,
    multi: multi.ic.group.account.cookie,
  }
  const multiCy = entries.find((entry) => entry.owner === 'multi' && entry.workbench === 'cy')!
  await assertUnauthMatrix(multiCy)
  await assertForeignMatrix(entries, actors)
  await assertMultiCrossWorkbenchDenied(multi)
  await assertMultiRevocation(multiCy, multi)
}
