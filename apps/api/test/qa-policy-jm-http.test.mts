import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'
import { promptTestBase, type PromptTestBase } from './support/jm-006-http-fixtures.mts'
import {
  extractTailFrame,
  syntheticMp4,
  syntheticPng,
  uploadFirstSegmentBytes,
} from './support/jm-006-http-fixtures.mts'
import { createTwoSegmentTask } from './support/jm-006-http-scenarios.mts'
import {
  asAccount,
  createTourWithOutfits,
  extractWardrobe,
  sourceVersionIdOf,
  syntheticVideo,
  uploadFirstSegmentBytes as uploadReferenceFirstSegment,
  type ReferenceBase,
} from './support/jm-008-reference-http-flow.mts'
import { referenceBase } from './support/jm-008-reference-http-flow.mts'
import { extractionOf } from './support/jm-008-reference-http-assert.mts'
import { assertJmError } from './support/jm-http-flow.mts'
import { getTourTask } from './support/jm-007-tour-http-flow.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jmpolicy',
    label: 'QA 缓存策略即梦 API',
    media: true,
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

function jmContext(): PermissionContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function lastProbeVersion(base: PromptTestBase): string {
  const probes = base.mediaSimulator.requests.filter((request) => request.path.includes('/media/probe'))
  const body = probes.at(-1)?.body as { assetVersionId?: unknown } | undefined
  const versionId = body?.assetVersionId
  assert.equal(typeof versionId, 'string')
  return versionId as string
}

async function addMember(
  ctx: PermissionContext,
  group: { workspaceId: string; account: { cookie: string } },
  role: 'member' | 'viewer',
  label: string,
) {
  const email = `qa-jm-${label}-${Date.now()}@example.test`
  const account = await createActiveAccount(ctx, email, `QA JM ${label}`)
  const invitationId = await inviteMember(ctx, group.account.cookie, group.workspaceId, email, role)
  await acceptInvitation(ctx, account.cookie, invitationId)
  return account
}

async function downgrade(
  ctx: PermissionContext,
  base: { workspaceId: string; account: { cookie: string } },
  userId: string,
) {
  const response = await ctx.client.request(`/v1/workspaces/${base.workspaceId}/members/${userId}`, {
    method: 'PATCH',
    cookie: base.account.cookie,
    body: { role: 'viewer' },
  })
  assert.equal(response.status, 200, response.text)
}

type TailSetup = {
  base: PromptTestBase
  taskId: string
  sourceVersionId: string
}

async function prepareTail(ctx: PermissionContext): Promise<TailSetup> {
  const base = await promptTestBase(ctx, env.modelsSimulator!, env.simulator!, 'policy')
  const task = await createTwoSegmentTask(base)
  const uploaded = await uploadFirstSegmentBytes(base, task.id, {
    expectedVersion: 1,
    fileName: 'first-policy.mp4',
    bytes: syntheticMp4('policy-tail'),
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(uploaded.status, 200, uploaded.text)
  const sourceVersionId = lastProbeVersion(base)
  const png = syntheticPng(720, 1280, [50, 120, 200])
  base.mediaSimulator.setFrameFixture(sourceVersionId, {
    bytes: png,
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  return { base, taskId: task.id, sourceVersionId }
}

async function assertTailUserIsolationAndRevocation(setup: TailSetup, ctx: PermissionContext): Promise<void> {
  const { base, taskId } = setup
  const first = await extractTailFrame(base, taskId, { expectedVersion: 2 })
  assert.equal(first.status, 200, first.text)
  assert.equal((first.body as { cache_hit: boolean }).cache_hit, false)
  assert.equal(base.mediaSimulator.executions.size, 1)
  const repeat = await extractTailFrame(base, taskId, { expectedVersion: 3 })
  assert.equal(repeat.status, 200, repeat.text)
  assert.equal((repeat.body as { cache_hit: boolean }).cache_hit, true)
  assert.equal(base.mediaSimulator.executions.size, 1)
  const member = await addMember(ctx, base.group, 'member', 'tail')
  const memberBase = { ...base, group: { ...base.group, account: member } }
  const memberResult = await extractTailFrame(memberBase, taskId, { expectedVersion: 3 })
  assert.equal(memberResult.status, 200, memberResult.text)
  assert.equal((memberResult.body as { cache_hit: boolean }).cache_hit, false, '不同用户不得命中彼此尾帧缓存')
  assert.equal((memberResult.body as { task: { version: number } }).task.version, 4)
  assert.equal(base.mediaSimulator.executions.size, 2)
  await downgrade(ctx, base.group, member.userId)
  assertJmError(
    await extractTailFrame(memberBase, taskId, { expectedVersion: 4 }),
    memberBase.group,
    403,
    'ROLE_FORBIDDEN',
  )
  assert.equal(base.mediaSimulator.executions.size, 2)
}

test('尾帧缓存按用户隔离，成员降级后不得绕过授权复用缓存', async () => {
  const ctx = jmContext()
  const setup = await prepareTail(ctx)
  await assertTailUserIsolationAndRevocation(setup, ctx)
})

type WardrobeSetup = {
  base: ReferenceBase
  taskId: string
  firstVideo: Buffer
  sourceVersionId: string
  ownerKey: string
}

async function prepareWardrobe(ctx: PermissionContext): Promise<WardrobeSetup> {
  const base = await referenceBase(ctx, env, 'policy-wardrobe')
  const task = await createTourWithOutfits(base)
  const firstVideo = syntheticVideo({ width: 720, height: 1280, seconds: 2, color: 'teal' })
  const uploaded = await uploadReferenceFirstSegment(base, task.id, {
    expectedVersion: 2,
    fileName: 'first-teal-policy.mp4',
    bytes: firstVideo,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(uploaded.status, 200, uploaded.text)
  const sourceVersionId = sourceVersionIdOf(base)
  base.mediaSimulator.setFrameFixture(sourceVersionId, {
    bytes: syntheticPng(720, 1280, [230, 230, 230]),
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const before = await getTourTask(base, task.id)
  const crop = { x: 160, y: 320, width: 400, height: 400 }
  const extracted = extractionOf(
    await extractWardrobe(base, task.id, { expectedVersion: before.version, crop }),
  )
  assert.equal(extracted.cache_hit, false)
  return {
    base,
    taskId: task.id,
    firstVideo,
    sourceVersionId,
    ownerKey: String(extracted.extraction.cache_key),
  }
}

async function assertWardrobeCacheIsolation(setup: WardrobeSetup, ctx: PermissionContext): Promise<void> {
  const { base, taskId, firstVideo, ownerKey } = setup
  const beforeRepeat = await getTourTask(base, taskId)
  const crop = { x: 160, y: 320, width: 400, height: 400 }
  const repeat = extractionOf(
    await extractWardrobe(base, taskId, { expectedVersion: beforeRepeat.version, crop }),
  )
  assert.equal(repeat.cache_hit, true)
  assert.equal(repeat.extraction.cache_key, ownerKey)
  const executionsBeforeMember = base.mediaSimulator.executions.size
  const member = await addMember(ctx, base.group, 'member', 'wardrobe')
  const memberBase = asAccount(base, member)
  const memberTask = await createTourWithOutfits(memberBase)
  const uploaded = await uploadReferenceFirstSegment(memberBase, memberTask.id, {
    expectedVersion: 2,
    fileName: 'first-teal-member.mp4',
    bytes: firstVideo,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(uploaded.status, 200, uploaded.text)
  const memberSource = sourceVersionIdOf(memberBase)
  base.mediaSimulator.setFrameFixture(memberSource, {
    bytes: syntheticPng(720, 1280, [230, 230, 230]),
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const memberBefore = await getTourTask(memberBase, memberTask.id)
  const memberExtract = extractionOf(
    await extractWardrobe(memberBase, memberTask.id, {
      expectedVersion: memberBefore.version,
      crop,
    }),
  )
  assert.equal(memberExtract.cache_hit, false)
  assert.notEqual(memberExtract.extraction.cache_key, ownerKey)
  assert.match(String(memberExtract.extraction.cache_key), /^wardrobe-v1-[0-9a-f]{64}$/u)
  assert.equal(base.mediaSimulator.executions.size, executionsBeforeMember + 1)
  await downgrade(ctx, base.group, member.userId)
  const latest = await getTourTask(memberBase, memberTask.id)
  assertJmError(
    await extractWardrobe(memberBase, memberTask.id, {
      expectedVersion: latest.version,
      crop,
    }),
    memberBase.group,
    403,
    'ROLE_FORBIDDEN',
  )
}

test('服装提取缓存同用户同摘要命中、跨用户隔离，降级后拒绝复用', async () => {
  const ctx = jmContext()
  const setup = await prepareWardrobe(ctx)
  await assertWardrobeCacheIsolation(setup, ctx)
})
