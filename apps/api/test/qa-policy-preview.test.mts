import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { UploadedAsset } from './support/assets-http-flow.mts'
import type { ProbeFixture } from './support/mp-003-simulator.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type SyntheticGroup,
} from './support/projects-http-flow.mts'
import {
  assertOriginalReadable,
  cleanupPreview,
  ensurePreview,
  executionsOf,
  mapPreview,
  preparePreviewScenario,
  previewContext,
  previewRequestOf,
  proxyFixture,
  releaseLease,
  submissionsOf,
  syntheticVideo,
  type PreviewRequest,
} from './support/preview-http-flow.mts'
import { previewOf } from './support/preview-http-scenarios.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'

const PROBE: ProbeFixture = {
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 0,
  firstPts: 0,
  durationPts: 6000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  frameRateNumerator: 24_000,
  frameRateDenominator: 1001,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
}

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'qapreview',
    label: 'QA 缓存策略预览 API',
    media: true,
    previewCacheTtlSeconds: 0,
    previewWaitMs: 150,
  })
  ctx = previewContext(env)
})

after(async () => {
  await env?.stop()
})

type ProjectPair = {
  group: SyntheticGroup
  projectA: { id: string; name: string; version: number; updatedAt: string; canWrite: boolean }
  projectB: { id: string; name: string; version: number; updatedAt: string; canWrite: boolean }
  assetA: UploadedAsset
  assetB: UploadedAsset
}

async function uploadFor(
  group: SyntheticGroup,
  project: ProjectPair['projectA'],
  bytes: Buffer,
  name: string,
): Promise<UploadedAsset> {
  const asset = await uploadNewAsset(ctx, group, project, {
    fileName: `${name}.mp4`,
    contentType: 'video/mp4',
    bytes,
    name,
    category: 'video',
    purpose: 'source',
  })
  assert.ok(env.simulator)
  env.simulator.setProbe(asset.version.versionId, PROBE)
  env.simulator.setTranscodeFixture(
    asset.version.versionId,
    proxyFixture(syntheticVideo(120 + (name === 'A' ? 1 : 2)), {
      durationPts: 6000,
      timeBaseNumerator: 1,
      timeBaseDenominator: 1000,
    }),
  )
  return asset
}

async function prepareProjects(label: string): Promise<ProjectPair> {
  const group = await createSyntheticGroup(ctx, `qa-preview-${label}`, 'ic')
  const projectA = await createNamedProject(ctx, group, `预览项目 A ${label}`)
  const projectB = await createNamedProject(ctx, group, `预览项目 B ${label}`)
  const bytes = syntheticVideo(910, 64)
  const assetA = await uploadFor(group, projectA, bytes, 'A')
  const assetB = await uploadFor(group, projectB, bytes, 'B')
  return { group, projectA, projectB, assetA, assetB }
}

function requestFor(pair: ProjectPair, which: 'A' | 'B', cookie?: string): PreviewRequest {
  const project = which === 'A' ? pair.projectA : pair.projectB
  const asset = which === 'A' ? pair.assetA : pair.assetB
  return {
    group: pair.group,
    project,
    assetId: asset.asset.id,
    versionId: asset.version.versionId,
    ...(cookie === undefined ? {} : { cookie }),
  }
}

async function assertCrossProjectIsolation(pair: ProjectPair): Promise<void> {
  const requestA = requestFor(pair, 'A')
  const requestB = requestFor(pair, 'B')
  const firstA = await ensurePreview(ctx, requestA)
  assert.equal(firstA.status, 200, firstA.text)
  const firstB = await ensurePreview(ctx, requestB)
  assert.equal(firstB.status, 200, firstB.text)
  const previewA = previewOf(firstA)
  const previewB = previewOf(firstB)
  assert.equal(previewA.cache.hit, false)
  assert.equal(previewB.cache.hit, false, '不同项目同摘要不得串用预览缓存')
  assert.notEqual(previewB.cache.scopeHash, previewA.cache.scopeHash)
  assert.equal(submissionsOf(env.simulator!, pair.assetA.version.versionId).length, 1)
  assert.equal(submissionsOf(env.simulator!, pair.assetB.version.versionId).length, 1)
  await releaseLease(ctx, requestB, { leaseId: previewB.lease?.id })
  const cleanedB = await cleanupPreview(ctx, requestB)
  assert.equal(cleanedB.status, 200, cleanedB.text)
  const mappedA = await mapPreview(ctx, requestA, '1')
  assert.equal(mappedA.status, 200, mappedA.text)
  const mappedB = await mapPreview(ctx, requestB, '1')
  assert.equal(mappedB.status, 409)
  const scenarioA = {
    ctx,
    platform: env.platform,
    simulator: env.simulator!,
    cacheDir: env.previewCacheDir!,
    group: pair.group,
    project: pair.projectA,
    asset: pair.assetA,
  }
  const scenarioB = { ...scenarioA, project: pair.projectB, asset: pair.assetB }
  await assertOriginalReadable(ctx, scenarioA)
  await assertOriginalReadable(ctx, scenarioB)
  assert.equal(executionsOf(env.simulator!, pair.assetA.version.versionId).length, 1)
  assert.equal(executionsOf(env.simulator!, pair.assetB.version.versionId).length, 1)
}

async function readEntry(cacheDir: string, preview: { cache: { scopeHash: string } }, sha256: string) {
  const path = join(cacheDir, preview.cache.scopeHash, `${sha256}.json`)
  return { path, entry: JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown> }
}

async function assertRecipePolicyInvalidation(): Promise<void> {
  const scenario = await preparePreviewScenario(env, 'recipe-tamper', {
    seed: 21,
    fixture: proxyFixture(syntheticVideo(221)),
  })
  const request = previewRequestOf(scenario)
  const first = await ensurePreview(ctx, request)
  assert.equal(first.status, 200, first.text)
  assert.equal(previewOf(first).cache.hit, false)
  const preview = previewOf(first)
  const { path, entry } = await readEntry(scenario.cacheDir, preview, scenario.asset.sha256)
  const recipe = entry.recipe as Record<string, unknown>
  assert.equal(typeof recipe.maxBytes, 'number')
  recipe.maxBytes = 12345
  entry.recipeId = 'tampered-recipe'
  await writeFile(path, JSON.stringify(entry))
  const afterTamper = await ensurePreview(ctx, request)
  assert.equal(afterTamper.status, 200, afterTamper.text)
  const tamperedView = previewOf(afterTamper)
  assert.equal(tamperedView.recipe.id, 'optisensus-preview-box1280x720-v1:1280x720@24')
  assert.equal(tamperedView.cache.hit, false, '配方被改动后必须回源重建并重提')
  assert.equal(submissionsOf(scenario.simulator, scenario.asset.version.versionId).length, 2)
  const rewritten = (await readEntry(scenario.cacheDir, tamperedView, scenario.asset.sha256)).entry
  assert.equal((rewritten.recipe as Record<string, unknown>).maxBytes, 1024 * 1024 * 1024)
  await writeFile(path, '{broken')
  const afterCorrupt = await ensurePreview(ctx, request)
  assert.equal(afterCorrupt.status, 200, afterCorrupt.text)
  assert.equal(previewOf(afterCorrupt).cache.hit, false)
  assert.equal(submissionsOf(scenario.simulator, scenario.asset.version.versionId).length, 3)
}

async function assertRevocationDoesNotBypassCache(): Promise<void> {
  const scenario = await preparePreviewScenario(env, 'revocation', {
    seed: 22,
    fixture: proxyFixture(syntheticVideo(222)),
  })
  const email = `qa-preview-member-${Date.now()}@example.test`
  const member = await createActiveAccount(ctx, email, 'QA 预览成员')
  const invitationId = await inviteMember(
    ctx,
    scenario.group.account.cookie,
    scenario.group.workspaceId,
    email,
    'member',
  )
  await acceptInvitation(ctx, member.cookie, invitationId)
  const memberRequest = previewRequestOf(scenario, member.cookie)
  const before = await ensurePreview(ctx, memberRequest)
  assert.equal(before.status, 200, before.text)
  assert.equal(previewOf(before).cache.hit, false)
  const submissions = submissionsOf(scenario.simulator, scenario.asset.version.versionId).length
  const downgraded = await ctx.client.request(
    `/v1/workspaces/${scenario.group.workspaceId}/members/${member.userId}`,
    { method: 'PATCH', cookie: scenario.group.account.cookie, body: { role: 'viewer' } },
  )
  assert.equal(downgraded.status, 200, downgraded.text)
  const denied = await ensurePreview(ctx, memberRequest)
  assert.equal(denied.status, 403, denied.text)
  assert.equal(submissionsOf(scenario.simulator, scenario.asset.version.versionId).length, submissions)
  await assertOriginalReadable(ctx, scenario)
}

test('不同项目使用同摘要素材时预览缓存隔离，清理不影响其他项目与原件', async () => {
  const pair = await prepareProjects('projects')
  await assertCrossProjectIsolation(pair)
})

test('预览配方被篡改或缓存损坏时回源重建，并恢复当前配方', async () => {
  await assertRecipePolicyInvalidation()
})

test('成员降级后缓存命中不能绕过写权限，原素材保持可读', async () => {
  await assertRevocationDoesNotBypassCache()
})
