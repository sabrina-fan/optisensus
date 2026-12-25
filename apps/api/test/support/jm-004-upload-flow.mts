import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { putPart, sha256Hex, splitParts } from './assets-http-flow.mts'
import { assertJmError, createTask, fetchGrant, getTask, jmSend, taskBody, taskOf } from './jm-http-flow.mts'
import {
  benchmarkOf,
  benchmarkPath,
  createTranscriptionTask,
  grantOfResponse,
  issueBenchmarkGrant,
  readBenchmark,
  startBenchmarkUpload,
  transcribePath,
  transcriptionPath,
  uploadBenchmark,
  uploadBenchmarkParts,
} from './jm-004-http-support.mts'
import {
  syntheticBenchmarkBytes,
  syntheticBenchmarkContentType,
  syntheticBenchmarkFileName,
} from './jm-004-transcription-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import { assertJmSafe } from './jm-http-view-flow.mts'

type UploadBase = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  taskId: string
  platform: AssetsPlatformStub
}

async function assertBenchmarkValidation(base: UploadBase): Promise<void> {
  assert.equal(await readBenchmark(base.ctx, base.group, base.project.id, base.taskId), null)
  assertJmError(
    await issueBenchmarkGrant(base.ctx, base.group, base.project.id, base.taskId, { purpose: 'transfer' }),
    base.group,
    409,
    'JM_BENCHMARK_REQUIRED',
  )
  const path = `${benchmarkPath(base.group, base.project.id, base.taskId)}/uploads`
  for (const [body, status, code] of [
    [{ fileName: '样片.txt', contentType: 'video/mp4', byteSize: 10 }, 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [{ fileName: '样片.mp4', contentType: 'audio/mpeg', byteSize: 10 }, 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [{ fileName: '样片.mp4', contentType: 'video/mp4', byteSize: 0 }, 400, 'INVALID_JM_INPUT'],
    [
      { fileName: '样片.mp4', contentType: 'video/mp4', byteSize: 2 * 1024 * 1024 * 1024 + 1 },
      413,
      'JM_UPLOAD_TOO_LARGE',
    ],
    [
      { fileName: '样片.mp4', contentType: 'video/mp4', byteSize: 10, workspaceId: 'ws-forged' },
      400,
      'INVALID_JM_INPUT',
    ],
  ] as const) {
    assertJmError(await jmSend(base.ctx, base.group, 'POST', path, body), base.group, status, code)
  }
}

function assertTicket(upload: Awaited<ReturnType<typeof startBenchmarkUpload>>, bytes: Buffer): void {
  assert.equal(upload.status, 'pending')
  assert.equal(upload.fileName, syntheticBenchmarkFileName)
  assert.equal(upload.contentType, syntheticBenchmarkContentType)
  assert.equal(upload.byteSize, bytes.length)
  assert.equal(upload.retentionClass, 'original')
  assert.equal(upload.partCount, Math.ceil(bytes.length / upload.partSizeBytes))
  assert.ok(upload.uploadGrant)
  assert.equal(upload.uploadGrant.method, 'PUT')
  assert.ok(upload.uploadGrant.url.length > 0)
  assert.ok(!Object.hasOwn(upload, 'libraryId'))
  assert.ok(!Object.hasOwn(upload, 'role'))
  assert.ok(!Object.hasOwn(upload, 'taskId'))
}

function assertRegisteredBenchmark(
  benchmark: NonNullable<ReturnType<typeof benchmarkOf>>,
  bytes: Buffer,
  digest: string,
): void {
  assert.equal(benchmark.fileName, syntheticBenchmarkFileName)
  assert.equal(benchmark.contentType, syntheticBenchmarkContentType)
  assert.equal(benchmark.byteSize, bytes.length)
  assert.equal(benchmark.sha256, digest)
  assert.ok(Date.parse(benchmark.createdAt) <= Date.parse(benchmark.updatedAt))
}

async function assertUploadRenewAndDigest(base: UploadBase): Promise<void> {
  const bytes = syntheticBenchmarkBytes
  const upload = await startBenchmarkUpload(base.ctx, base.group, base.project.id, base.taskId)
  assertTicket(upload, bytes)
  const renewPath = `${benchmarkPath(base.group, base.project.id, base.taskId)}/uploads/${upload.uploadId}/grant`
  const renewed = await jmSend(base.ctx, base.group, 'POST', renewPath, {})
  assert.equal(renewed.status, 200, renewed.text)
  const renewedUpload = (renewed.body as { upload?: { uploadGrant?: { url: string } } }).upload
  const renewedUrl = renewedUpload?.uploadGrant?.url
  assert.ok(renewedUrl)
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', renewPath, { extra: true }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  const completePath = `${benchmarkPath(base.group, base.project.id, base.taskId)}/uploads/${upload.uploadId}/complete`
  const parts = splitParts(bytes, upload.partSizeBytes)
  for (const [index, part] of parts.entries()) {
    const put = await putPart(renewedUrl, index + 1, part, upload.contentType)
    assert.equal(put.status, 200, put.text)
  }
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', completePath, { sha256: '0'.repeat(64) }),
    base.group,
    422,
    'JM_UPLOAD_DIGEST_MISMATCH',
  )
  const digest = sha256Hex(bytes)
  const completed = await jmSend(base.ctx, base.group, 'POST', completePath, { sha256: digest })
  assert.equal(completed.status, 201, completed.text)
  const benchmark = benchmarkOf(completed, 201)
  assert.ok(benchmark)
  assertRegisteredBenchmark(benchmark, bytes, digest)
  const holder = `jm-task-benchmark:${base.taskId}`
  const acquired = base.platform.holdEvents.filter((event) => event.action === 'acquire')
  const latest = acquired.at(-1)
  assert.ok(latest)
  assert.equal(latest.holderId, holder)
  assert.deepEqual(base.platform.activeHolds(latest.versionId), [holder])
  const repeated = benchmarkOf(
    await jmSend(base.ctx, base.group, 'POST', completePath, { sha256: digest }),
    200,
  )
  assert.deepEqual(repeated, benchmark)
  assert.equal(base.platform.holdEvents.filter((event) => event.action === 'acquire').length, acquired.length)
  assert.deepEqual(await readBenchmark(base.ctx, base.group, base.project.id, base.taskId), benchmark)
  const grant = await grantOfResponse(
    await issueBenchmarkGrant(base.ctx, base.group, base.project.id, base.taskId, { purpose: 'transfer' }),
  )
  assert.equal(grant.purpose, 'transfer')
  assert.equal(grant.method, 'GET')
  assert.equal(grant.versionId, latest.versionId)
  const fetched = await fetchGrant(grant)
  assert.equal(fetched.status, 200)
  assert.deepEqual(fetched.bytes, bytes)
}

async function assertBenchmarkReplacement(base: UploadBase): Promise<void> {
  const firstVersion = base.platform.holdEvents.find((event) => event.action === 'acquire')?.versionId
  assert.ok(firstVersion)
  const replacement = Buffer.from('synthetic-jm-004-replacement-bytes-0002', 'utf8')
  const { benchmark } = await uploadBenchmarkParts(
    base.ctx,
    base.group,
    base.project.id,
    base.taskId,
    replacement,
  )
  assert.equal(benchmark.sha256, sha256Hex(replacement))
  assert.notEqual(benchmark.sha256, sha256Hex(syntheticBenchmarkBytes))
  const holder = `jm-task-benchmark:${base.taskId}`
  assert.deepEqual(base.platform.activeHolds(firstVersion), [])
  const acquires = base.platform.holdEvents.filter((event) => event.action === 'acquire')
  const latest = acquires.at(-1)
  assert.ok(latest)
  assert.notEqual(latest.versionId, firstVersion)
  assert.deepEqual(base.platform.activeHolds(latest.versionId), [holder])
  assert.ok(
    base.platform.holdEvents.some(
      (event) => event.action === 'release' && event.versionId === firstVersion && event.holderId === holder,
    ),
  )
  assert.deepEqual(await readBenchmark(base.ctx, base.group, base.project.id, base.taskId), benchmark)
}

export async function runBenchmarkScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-transcription-upload', 'jm')
  const project = await createNamedProject(ctx, group, '转写对标视频项目')
  const task = await createTranscriptionTask(ctx, group, project)
  const base: UploadBase = { ctx, group, project, taskId: task.id, platform }
  await assertBenchmarkValidation(base)
  await assertUploadRenewAndDigest(base)
  await assertBenchmarkReplacement(base)
}

async function viewerAccount(ctx: PermissionContext, group: SyntheticGroup) {
  const viewer = await createActiveAccount(ctx, 'jm-transcription-viewer@example.test', '转写只读成员')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  return viewer
}

type ViewerCaller = { cookie: string; extra: readonly string[] }
type ViewerRequest = { method: 'GET' | 'POST'; path: string; body?: unknown }
type AccessIds = { projectId: string; taskId: string }
type CreatedTask = Awaited<ReturnType<typeof createTranscriptionTask>>

async function sendAsViewer(
  ctx: PermissionContext,
  group: SyntheticGroup,
  caller: ViewerCaller,
  request: ViewerRequest,
) {
  const response = await ctx.client.request(request.path, {
    method: request.method,
    cookie: caller.cookie,
    ...(request.body === undefined ? {} : { body: request.body }),
  })
  assertJmSafe(response, group, caller.extra)
  return response
}

async function assertViewerReads(
  ctx: PermissionContext,
  group: SyntheticGroup,
  caller: ViewerCaller,
  ids: AccessIds,
): Promise<void> {
  const benchmark = await sendAsViewer(ctx, group, caller, {
    method: 'GET',
    path: benchmarkPath(group, ids.projectId, ids.taskId),
  })
  assert.equal(benchmark.status, 200)
  const state = await sendAsViewer(ctx, group, caller, {
    method: 'GET',
    path: transcriptionPath(group, ids.projectId, ids.taskId),
  })
  assert.equal(state.status, 200, state.text)
}

async function assertViewerWritesForbidden(
  ctx: PermissionContext,
  group: SyntheticGroup,
  caller: ViewerCaller,
  ids: AccessIds,
): Promise<void> {
  const uploadBody = {
    fileName: syntheticBenchmarkFileName,
    contentType: syntheticBenchmarkContentType,
    byteSize: syntheticBenchmarkBytes.length,
  }
  const requests: ViewerRequest[] = [
    {
      method: 'POST',
      path: `${benchmarkPath(group, ids.projectId, ids.taskId)}/uploads`,
      body: uploadBody,
    },
    {
      method: 'POST',
      path: transcribePath(group, ids.projectId, ids.taskId),
      body: { modelProfileKey: 'speech-primary' },
    },
    {
      method: 'POST',
      path: `${transcriptionPath(group, ids.projectId, ids.taskId)}/punctuation-preview`,
      body: { script: '今天天气很好,我们一起去公园。' },
    },
  ]
  for (const request of requests) {
    assertJmError(await sendAsViewer(ctx, group, caller, request), group, 403, 'ROLE_FORBIDDEN')
  }
}

async function assertIsolation(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
  otherProject: ProjectIdentity,
  task: CreatedTask,
): Promise<void> {
  const anonymous = await ctx.client.request(transcriptionPath(group, projectId, task.id))
  assert.equal(anonymous.status, 401)
  assert.equal((anonymous.body as { code?: string }).code, 'SESSION_REQUIRED')
  assertJmError(
    await jmSend(ctx, group, 'GET', transcriptionPath(group, otherProject.id, task.id)),
    group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  const unchanged = taskOf(await getTask(ctx, group, projectId, task.id), 200)
  assert.equal(unchanged.version, task.version)
  assert.equal(unchanged.script, task.script)
}

async function assertTamperedTranscribe(
  ctx: PermissionContext,
  group: SyntheticGroup,
  ids: AccessIds,
): Promise<void> {
  assertJmError(
    await jmSend(ctx, group, 'POST', transcribePath(group, ids.projectId, ids.taskId), {
      modelProfileKey: 'speech-primary',
      ownerNamespace: 'ns_forged',
    }),
    group,
    400,
    'INVALID_JM_INPUT',
  )
}

export async function runTranscriptionAccessScenario(ctx: PermissionContext): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-transcription-access', 'jm')
  const project = await createNamedProject(ctx, group, '转写权限项目')
  const otherProject = await createNamedProject(ctx, group, '转写隔离项目')
  const task = await createTranscriptionTask(ctx, group, project)
  await uploadBenchmark(ctx, group, project.id, task.id)
  const viewer = await viewerAccount(ctx, group)
  const caller: ViewerCaller = { cookie: viewer.cookie, extra: [viewer.userId, viewer.email] }
  const ids: AccessIds = { projectId: project.id, taskId: task.id }
  await assertViewerReads(ctx, group, caller, ids)
  await assertViewerWritesForbidden(ctx, group, caller, ids)
  await assertIsolation(ctx, group, project.id, otherProject, task)
  await assertTamperedTranscribe(ctx, group, ids)
}

export async function runLockedScenario(ctx: PermissionContext): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-transcription-locked', 'jm')
  const project = await createNamedProject(ctx, group, '转写锁定项目')
  const locked = taskOf(
    await createTask(ctx, group, project.id, taskBody({ name: '已生成任务', spent: 25 })),
    201,
  )
  assert.ok(locked.id)
  const uploadPath = `${benchmarkPath(group, project.id, locked.id)}/uploads`
  const upload = await jmSend(ctx, group, 'POST', uploadPath, {
    fileName: syntheticBenchmarkFileName,
    contentType: syntheticBenchmarkContentType,
    byteSize: syntheticBenchmarkBytes.length,
  })
  assertJmError(upload, group, 409, 'JM_TASK_LOCKED')
  assertJmError(
    await jmSend(ctx, group, 'POST', transcribePath(group, project.id, locked.id), {
      modelProfileKey: 'speech-primary',
    }),
    group,
    409,
    'JM_TASK_LOCKED',
  )
}
