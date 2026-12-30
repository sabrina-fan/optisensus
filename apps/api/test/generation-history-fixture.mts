import { connectGeneratedClient } from '@optisensus/database'
import { createHash } from 'node:crypto'
import {
  createActiveAccount,
  inviteMember,
  acceptInvitation,
  type ActiveAccount,
} from './support/permissions-http-flow.mts'
import { syntheticVideo } from './support/preview-http-flow.mts'
import { requestReadGrant, syntheticPng } from './support/assets-http-flow.mts'
import { harnessAdminSession } from './support/platform-admin-http.mts'
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'

export async function setup(t: TestContext) {
  const env = await startApiHttpTestEnvironment({ batch: 'ghapi', label: 'generation-history' })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  const group = await createSyntheticGroup(ctx, 'gh', 'ic')
  const project = await createNamedProject(ctx, group, '历史')
  const path =
    '/v1/workbench/workspaces/' +
    group.workspaceId +
    '/workbenches/ic/projects/' +
    project.id +
    '/generation-history'
  const response = await ctx.client.request(path + '?kind=image&view=normal', {
    cookie: group.account.cookie,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, { status: 'ok', canManage: true, items: [], nextCursor: null })
  const url = env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!
  const db = await connectGeneratedClient('business', url)
  t.after(() => db.$disconnect())
  const { connectAssetStore } = (await import(
    new URL('../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../src/asset-store.js')
  const store = await connectAssetStore(url)
  t.after(() => store.disconnect())
  const member = await createActiveAccount(ctx, 'history-member@example.test', '历史成员')
  const admin = group.account
  await acceptInvitation(
    ctx,
    member.cookie,
    await inviteMember(ctx, admin.cookie, group.workspaceId, member.email, 'member'),
  )
  const platform = await harnessAdminSession({
    base: env.base,
    space: env.space,
    request: (...args) => ctx.client.request(...args),
  })
  const other = await createNamedProject(ctx, group, '其他项目')
  return { ctx, env, db, store, group, path, project, other, member, admin, platform }
}
export type Scenario = Awaited<ReturnType<typeof setup>>

type Target = { id: string; version: number }
type Output = { assetId: string; versionId: string; fileName: string; contentType: string; byteSize: number }
type Item = Target & {
  mine: boolean
  protectedReason: string | null
  outputs: Output[]
  trashedAt: string | null
  reviewAfter: string | null
}
export type Page = { items: Item[]; canManage: boolean; nextCursor: string | null }
export const createdAt = new Date('2025-03-01T11:45:22.101Z')
export const target = (id: string, version = 1) => ({ id, version })
export function record(s: Scenario, id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    workspaceId: s.group.workspaceId,
    ownerNamespace: s.group.namespace,
    projectId: s.project.id,
    userId: s.member.userId,
    kind: 'image',
    state: 'succeeded',
    model: 'fixture-model',
    pendingReview: false,
    outputs: [],
    createdAt,
    ...extra,
  }
}
export function api(s: Scenario, actor: ActiveAccount) {
  const request = (suffix: string, body?: unknown) =>
    s.ctx.client.request(s.path + suffix, {
      cookie: actor.cookie,
      ...(body === undefined ? {} : { method: 'POST', body }),
    })
  const list = async (view = 'normal', kind = 'image', cursor = '') => {
    const result = await request('?kind=' + kind + '&view=' + view + (cursor ? '&cursor=' + cursor : ''))
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('cache-control'), 'no-store')
    return result.body as Page
  }
  const change = async (action: string, items: Target[], expected = 200, kind = 'image') => {
    const result = await request('', { kind, action, items })
    assert.equal(result.status, expected)
    if (expected === 200) assert.deepEqual(result.body, { status: 'ok' })
  }
  const excluded = async (ids: string[], kind = 'image') => {
    const result = await request('/visibility', { kind, ids })
    assert.equal(result.status, 200)
    return result.body
  }
  return { list, change, excluded, request }
}

export async function seedOutput(s: Scenario, seed: number, projectId = s.project.id, video = false) {
  const bytes = video ? syntheticVideo(seed) : syntheticPng(seed)
  const fileName = 'new-' + seed + (video ? '.mp4' : '.png'),
    contentType = video ? 'video/mp4' : 'image/png'
  const ownerNamespace = s.group.namespace
  const versionId = s.env.platform.seedUnregisteredVersion({
    ownerNamespace,
    fileName,
    contentType,
    bytes,
    retentionClass: 'result',
  })
  const assetId = 'asset_' + seed
  await s.store.registerGeneratedArtifact({
    workspaceId: s.group.workspaceId,
    ownerNamespace,
    projectId,
    assetId,
    linkId: 'link_' + seed,
    assetName: '生成图',
    category: video ? 'video' : 'image',
    purpose: 'output',
    platformVersionId: versionId,
    digest: createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.length,
    mediaType: contentType,
    fileName,
  })
  return { bytes, output: { assetId, versionId, contentType, fileName, byteSize: bytes.length } }
}

export async function transfer(s: Scenario, output: Output, bytes: Buffer) {
  const { ctx, project, group, env } = s
  const response = await requestReadGrant(ctx, group, project, output.assetId, output.versionId, 'transfer')
  assert.equal(response.status, 201)
  const { grant } = response.body as {
    grant: { versionId: string; purpose: string; url: string; method: string }
  }
  assert.equal(grant.versionId, output.versionId)
  assert.equal(grant.purpose, 'transfer')
  assert.equal(grant.method, 'GET')
  assert.equal(new URL(grant.url).origin, new URL(env.platform.url).origin)
  const result = await fetch(grant.url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('content-type'), output.contentType)
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes)
}
