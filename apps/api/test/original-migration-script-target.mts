import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { createActiveAccount, inviteMember, revokeEntitlement } from './support/permissions-http-flow.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContext,
  scriptVideoRequest,
  type ScriptDetail,
  type ScriptVideoTarget,
} from './support/script-video-http-flow.mts'

const { connectAccessStore } = (await import(
  new URL('../dist/access-store.js', import.meta.url).href
)) as typeof import('../src/access-store.ts')
const { connectScriptVideoStore } = (await import(
  new URL('../dist/script-video/store.js', import.meta.url).href
)) as typeof import('../src/script-video/store.ts')
const { LocalObjectStorePlatform, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')

async function fixture(t: TestContext) {
  const env = await startApiHttpTestEnvironment({ batch: 'migscript', label: 'MIG-010 ScriptVideo' })
  t.after(() => env.stop())
  const ctx = scriptVideoContext(env)
  const target = await createScriptVideoTarget(ctx, 'migration')
  const { group } = target
  const other = { group, project: await createNamedProject(ctx, group, '另一目标') }
  const urls = env.space.runtimeEnv
  const access = await connectAccessStore(ctx.identityUrl, urls.OPTISENSUS_PROJECT_DATABASE_URL!)
  t.after(() => access.disconnect())
  const scriptVideo = await connectScriptVideoStore(urls.OPTISENSUS_PROJECT_DATABASE_URL!)
  t.after(() => scriptVideo.disconnect())
  const root = await mkdtemp(join(tmpdir(), 'mig-script-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const paths = {
    ledgerFile: join(root, 'ledger.sqlite'),
    objectStoreDir: join(root, 'objects'),
    artifactsDir: join(root, 'artifacts'),
  }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(() => platform.close())
  const deps = { access, scriptVideo, platform }
  const source = join(root, 'export')
  await mkdir(source)
  await writeExport(source)
  const scope = {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    userId: group.account.userId,
  }
  const request = { sources: [source], scope, paths }
  const plan = await runOriginalMigration('plan', request, deps)
  const unit = plan.units.find((u) => u.kind === 'script-video')!
  const mapping = {
    workbench: 'ic' as const,
    sourceKind: unit.kind,
    sourceProjectId: unit.id,
    projectId: target.project.id,
  }
  const apply = (...projectMappings: (typeof mapping)[]) =>
    runOriginalMigration('apply', { ...request, projectMappings }, deps)
  const list = async (project: ScriptVideoTarget) =>
    bodyOf<{ copies: ScriptDetail['copy'][] }>(await scriptVideoRequest(ctx, project, 'GET'), 200).copies
  return { ctx, target, other, source, apply, mapping, list, platform, request, deps }
}

async function writeExport(dir: string, prompt = '合成提示') {
  const nodes = [
    { id: 'source-1', type: 'text', metadata: { content: '合成原稿', seconds: 8 } },
    { id: 'prompt-1', type: 'text', metadata: { content: prompt } },
    { id: 'video-1', type: 'video', metadata: { storageKey: 'clip.mp4' } },
  ]
  const connections = ['source-1', 'prompt-1'].map((fromNodeId, referenceOrder) => ({
    id: 'edge-' + referenceOrder,
    fromNodeId,
    toNodeId: 'video-1',
    referenceOrder,
  }))
  const project = { id: 'script-video-1', title: '同名工程', nodes, connections }
  await writeFile(join(dir, 'project.json'), JSON.stringify({ project, files: [{ name: 'clip.mp4' }] }))
  await writeFile(join(dir, 'clip.mp4'), 'synthetic-video')
}

type Scenario = Awaited<ReturnType<typeof fixture>>

async function verifyReadback({ ctx, target, other, list }: Scenario, id: string) {
  assert.deepEqual(
    (await list(target)).map((c) => c.copyId),
    [id],
  )
  assert.deepEqual(await list(other), [])
  assert.equal((await scriptVideoRequest(ctx, other, 'GET', '/' + id)).status, 404)
  const detail = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'GET', '/' + id), 200)
  assert.equal(detail.version.rows[0]?.text, '合成原稿')
  assert.equal(detail.version.rows[0]?.seconds, 8)
  assert.deepEqual(
    detail.preview.nodes.map((n) => n.role),
    ['source', 'prompt', 'video'],
  )
  const roles = new Map(detail.preview.nodes.map((n) => [n.id, n.role]))
  assert.deepEqual(
    detail.preview.edges.map((e) => [roles.get(e.from), roles.get(e.to), e.referenceOrder]),
    [
      ['source', 'video', 0],
      ['prompt', 'video', 1],
    ],
  )
  assert.equal(detail.preview.nodes.find((n) => n.role === 'prompt')?.content, '合成提示')
  assert.deepEqual(detail.tasks, [])
  assert.deepEqual(detail.renders, [])
  const edited = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'PATCH', '/' + id, {
      expectedVersion: 1,
      scriptsText: '竖屏 8 秒\n合成修改稿',
    }),
    200,
  )
  assert.equal(edited.copy.latestVersion, 2)
}

test('MIG-010 脚本视频精确映射、HTTP 编辑重开、目标隔离和撤权', { timeout: 180000 }, async (t) => {
  const s = await fixture(t)
  const { target, ctx, apply, mapping, other, list } = s
  const first = await apply(mapping)
  assert.equal(first.thisRun.targetsCreated, 1)
  const id = first.mappings[0]!.targetId
  await verifyReadback(s, id)
  const media = first.files.find((f) => f.extension === 'mp4')!
  assert.equal(media.disposition, 'raw_preserved')
  assert.equal(media.artifactKind, 'raw')
  assert.ok(media.reasonCodes.includes('MEDIA_OR_ATTACHMENT_PRESERVED'))
  assert.equal(first.units[0]?.metrics.nodes, 3)
  assert.equal(first.units[0]?.metrics.connections, 2)
  assert.equal((await apply(mapping)).thisRun.targetsReused, 1)
  const reopened = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'GET', '/' + id), 200)
  assert.equal(reopened.copy.latestVersion, 2)
  assert.match(reopened.scriptsText, /合成修改稿/u)
  assert.equal(reopened.versions.length, 2)
  const second = await apply({ ...mapping, projectId: other.project.id })
  assert.equal(second.thisRun.targetsCreated, 1)
  assert.notEqual(second.mappings[0]?.targetId, id)
  assert.equal((await list(other))[0]?.latestVersion, 1)
  await verifyViewer(s, id)
  await verifyRefusals(s, id)
})

async function verifyViewer({ ctx, target, request, mapping, deps }: Scenario, id: string) {
  const { group } = target
  const viewer = await createActiveAccount(ctx, 'script-viewer@example.test', '合成只读成员')
  await inviteMember(ctx, group.account.cookie, group.workspaceId, viewer.email, 'viewer')
  const read = await scriptVideoRequest(ctx, target, 'GET', '/' + id, undefined, viewer.cookie)
  assert.equal(read.status, 404)
  assert.ok(!read.text.includes('合成修改稿'))
  const scope = { ...request.scope, userId: viewer.userId }
  const denied = await runOriginalMigration('apply', { ...request, scope, projectMappings: [mapping] }, deps)
  assert.ok(denied.units[0]?.reasonCodes.includes('IC_WRITE_DENIED'))
  assert.equal(denied.mappings.length, 0)
}

async function verifyRefusals(
  { apply, mapping, ctx, target, list, source, platform, other }: Scenario,
  id: string,
) {
  for (const result of [
    await apply(),
    await apply({ ...mapping, sourceProjectId: 'wrong' }),
    await apply({ ...mapping, sourceKind: 'ic-zip' }),
  ]) {
    assert.equal(result.units[0]?.status, 'raw_preserved')
    assert.ok(result.units[0]?.reasonCodes.includes('PROJECT_MAPPING_MISSING'))
    assert.equal(result.mappings.length, 0)
  }
  await assert.rejects(apply({ ...mapping, projectId: 'prj_unknown' }), /MIGRATION_PROJECT_NOT_AUTHORIZED/u)
  await assert.rejects(
    apply(mapping, { ...mapping, projectId: other.project.id }),
    /MIGRATION_PROJECT_MAPPING_CONFLICT/u,
  )
  await writeFile(join(source, 'clip.mp4'), 'changed-video-only')
  const changedMedia = await apply(mapping)
  assert.equal(changedMedia.units[0]?.status, 'raw_preserved')
  assert.equal(changedMedia.mappings.length, 0)
  assert.ok(changedMedia.units[0]?.reasonCodes.includes('SCRIPT_VIDEO_TARGET_CONFLICT'))
  await writeExport(source, '相同标题与原稿但不同提示')
  const conflict = await apply(mapping)
  assert.equal(conflict.units[0]?.status, 'raw_preserved')
  assert.equal(conflict.mappings.length, 0)
  assert.ok(!conflict.units[0]?.reasonCodes.includes('SCRIPT_VIDEO_MAPPED'))
  assert.deepEqual(
    (await list(target)).map((c) => [c.copyId, c.latestVersion]),
    [[id, 2]],
  )
  const { group } = target
  await revokeEntitlement(ctx, group.account.cookie, group.workspaceId, 'ic')
  assert.equal((await scriptVideoRequest(ctx, target, 'GET', '/' + id)).status, 403)
  await writeExport(source)
  const revoked = await apply(mapping)
  assert.equal(revoked.thisRun.targetsCreated, 0)
  assert.equal(revoked.thisRun.targetsReused, 0)
  assert.ok(revoked.units[0]?.reasonCodes.includes('IC_WRITE_DENIED'))
  assert.equal(platform.versionCount(), 0)
}
