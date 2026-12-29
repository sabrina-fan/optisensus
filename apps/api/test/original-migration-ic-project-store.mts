import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test, type TestContext } from 'node:test'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import { buildZip } from './support/imports-zip-builder.mts'
import type { BundleItem } from '../src/imports/bundle-policy.ts'

const load = (file: string) => import(new URL('../dist/' + file + '.js', import.meta.url).href)
const { connectAccessStore } = (await load('access-store')) as typeof import('../src/access-store.ts')
const { connectImportsStore } = (await load('imports-store')) as typeof import('../src/imports-store.ts')
const { connectPopostStore } = (await load('popost/store')) as typeof import('../src/popost/store.ts')
const { reviewBundle } = (await load(
  'imports/bundle-review',
)) as typeof import('../src/imports/bundle-review.ts')
const { LocalObjectStorePlatform, runOriginalMigration } = (await load(
  'original-migration/index',
)) as typeof import('../src/original-migration/index.ts')
const { createIcProjectAdapters } = (await load(
  'original-migration/ic-project-adapter',
)) as typeof import('../src/original-migration/ic-project-adapter.ts')
const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
async function fixture(root: string, source: string) {
  const items: BundleItem[] = []
  for (const kind of ['ic-popost', 'ic-pages', 'ic-remake']) {
    const dir = join(source, kind === 'ic-remake' ? 'remake' : 'popost')
    await mkdir(dir, { recursive: true })
    const bytes = Buffer.from(
      kind === 'ic-pages' ? '89504e470d0a1a0a00000000' : Buffer.from('0000ftyp' + kind).toString('hex'),
      'hex',
    )
    const sha256 = hash(bytes)
    const label = kind + (kind === 'ic-pages' ? '-p1.png' : '.mp4')
    await writeFile(join(dir, label), bytes)
    await writeFile(join(root, 'objects', sha256), bytes)
    const canvas = {
      ratio: '9:16',
      scenes: [{ heading: '镜头', body: '测试文字', seconds: 3 }],
      referenceHash: hash('missing'),
      futureField: 'unmapped',
    }
    const documents: Record<string, unknown> = { 'canvas.json': canvas }
    if (kind === 'ic-pages')
      documents['social-studio-project.json'] = {
        pages: [{ htmlPath: 'pages/p1.html' }],
        reviews: [],
        designMd: 'design',
      }
    else documents['video.json'] = { materials: [], segments: [{}], tracks: [] }
    if (kind === 'ic-remake') {
      documents['remake-map.json'] = { hash: canvas.referenceHash, shots: [{ start: 0, end: 90 }] }
      documents['remake-review.json'] = { fileHash: sha256, flagged: [1] }
    }
    const entries = Object.entries(documents).map(([name, value]) => ({ name, data: JSON.stringify(value) }))
    if (kind === 'ic-pages') entries.push({ name: 'pages/p1.html', data: 'passive' })
    await writeFile(join(dir, kind + '.zip'), buildZip(entries))
    items.push({
      kind,
      key: kind,
      title: kind,
      visibility: 'shared',
      reason: '',
      sources: [],
      payload: { documents, labels: { file: label }, referenceStatus: '仅供对照' },
      media: [
        {
          key: 'file',
          sha256,
          bytes: bytes.length,
          visibility: 'shared',
          contentType: kind === 'ic-pages' ? 'image/png' : 'video/mp4',
        },
      ],
    })
  }
  return items
}
async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'mig-ic-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = join(root, 'source')
  const previous = process.env.OPTISENSUS_BUNDLE_ROOT
  process.env.OPTISENSUS_BUNDLE_ROOT = root
  t.after(() => {
    if (previous === undefined) delete process.env.OPTISENSUS_BUNDLE_ROOT
    else process.env.OPTISENSUS_BUNDLE_ROOT = previous
  })
  await mkdir(join(root, 'objects'))
  const items = await fixture(root, source)
  const review = await reviewBundle(
    hash('release'),
    { items, source: 'ic', version: 1, targetUserId: null, sourceSha256: hash('source') },
    false,
  )
  assert.equal(review.entries.length, items.length)
  const { bundles, access, popost, imports } = await connectStores(t)
  const scope = { workspaceId: 'ws_icmig', ownerNamespace: 'ns_icmig', userId: 'ic-user' }
  const { workspaceId, ownerNamespace, userId } = scope
  const projectId = 'prj_' + randomUUID()
  const workbench = 'ic' as const
  await access.createScopedWorkspace(workspaceId, 'IC')
  await access.createEntitlement({ workspaceId, ownerNamespace, workbench, id: 'grant' })
  await access.createMembership({ workspaceId, userId, id: 'membership', grants: { grant: 'member' } })
  await access.createProject({ id: projectId, workspaceId, ownerNamespace, workbench, name: 'IC' })
  await bundles.publish(review, userId)
  const paths = {
    ledgerFile: join(root, 'ledger.sqlite'),
    artifactsDir: join(root, 'artifacts'),
    objectStoreDir: join(root, 'local'),
  }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(() => platform.close())
  const request = { sources: [source], scope, paths }
  const deps = { platform, access, popost }
  const adapters = createIcProjectAdapters({ access, projectId, popost, bundles })
  const apply = () => runOriginalMigration('apply', request, deps, { adapters })
  const owner = { workspaceId, ownerNamespace, workbench, ownerUserId: userId, projectId }
  return {
    apply,
    owner,
    scope,
    workbench,
    bundles,
    popost,
    access,
    request,
    deps,
    adapters,
    source,
    root,
    imports,
  }
}
test('MIG-010 仅将核过媒体和授权的工程落库，重复导入保留编辑', { timeout: 160000 }, async (t) => {
  const { apply, owner, scope, workbench, bundles, popost, access, request, deps, adapters, source } =
    await setup(t)
  const first = await apply()
  assert.equal(first.thisRun.targetsCreated, 3)
  assert.equal(first.summary.mapped, 6)
  assert.equal(first.summary.missingReferences, 1)
  const projects = await popost.listProjects(owner)
  assert.equal(projects.length, 2)
  const copies = (await bundles.list({ ...scope, workbench })).filter((row) => row.visibility === 'copy')
  assert.equal(copies.length, 1)

  assert.ok(first.files.every((f) => f.artifactKind === 'raw'))
  assert.ok(first.units.some((u) => u.unmappedFields.includes('canvas.futureField')))
  assert.ok(!JSON.stringify(first).includes('测试文字'))
  await editAndReopen({ owner, scope, workbench, bundles, popost, apply })
  const verified = await runOriginalMigration('verify', request, deps, { adapters })
  assert.ok(verified.checks.every((c) => c.status === 'passed'))
  const rollback = await runOriginalMigration('rollback', request, deps, { adapters })
  assert.equal(rollback.rollback?.removed, 0)
  assert.equal(rollback.rollback?.retained, 3)
  assert.equal((await popost.listProjects(owner)).length, projects.length)
  const wrongProject = createIcProjectAdapters({ access, bundles, popost, projectId: 'absent' })
  const blocked = await runOriginalMigration('apply', { ...request, batchId: 'mig_wrong_project' }, deps, {
    adapters: wrongProject,
  })
  assert.equal(blocked.summary.rejected, 6)
  assert.equal(blocked.thisRun.targetsCreated, 0)
  await rm(join(source, 'popost', 'ic-pages-p1.png'))
  const missing = await apply()
  assert.ok(
    missing.units.some(
      (u) => u.reasonCodes.includes('MEDIA_INCOMPLETE') && u.missingReferenceDigests.length === 1,
    ),
  )
  assert.equal(missing.thisRun.targetsCreated, 0)
  await access.setGrants(scope.workspaceId, scope.userId, { grant: 'viewer' })
  const denied = await apply()
  assert.equal(denied.summary.rejected, 5)
  assert.equal(denied.thisRun.targetsCreated, 0)
})

async function editAndReopen({
  owner,
  scope,
  workbench,
  bundles,
  popost,
  apply,
}: Pick<
  Awaited<ReturnType<typeof setup>>,
  'owner' | 'scope' | 'workbench' | 'bundles' | 'popost' | 'apply'
>) {
  const projects = await popost.listProjects(owner)
  const userScope = { ...scope, workbench }
  const copies = (await bundles.list(userScope)).filter((row) => row.visibility === 'copy')
  await editPopost(popost, owner)
  for (const copy of copies) {
    const item = await bundles.item(userScope, copy.id)
    assert.ok(item.media.length > 0)
    const payload = item.payload as { documents: { 'canvas.json': { scenes: { heading: string }[] } } }
    payload.documents['canvas.json'].scenes[0]!.heading = '修改镜头'
    await bundles.edit(userScope, copy.id, { expectedRevision: 1, title: '副本', payload })
    await assert.rejects(bundles.item({ ...userScope, userId: 'other' }, copy.id))
  }
  assert.equal((await apply()).thisRun.targetsCreated, 0)
  assert.deepEqual(await popost.listProjects({ ...owner, ownerUserId: 'other' }), [])
  for (const p of projects) {
    const reopened = await popost.findVersion(owner, p.id, 2)
    assert.equal(reopened?.snapshot.spec.scenes[0]?.heading, '修改镜头')
    assert.equal((await popost.listVersions(owner, p.id)).length, 2)
  }
  for (const copy of copies) {
    const reopened = await bundles.item(userScope, copy.id)
    assert.equal(reopened.revision, 2)
    assert.ok(JSON.stringify(reopened.payload).includes('修改镜头'))
  }
}

async function connectStores(t: TestContext) {
  const pg = await startTestPostgres()
  const stores: { disconnect(): Promise<void> }[] = []
  t.after(async () => {
    await Promise.all(stores.map((s) => s.disconnect()))
    await pg.stop()
  })
  const { runtimeEnv: env } = await provisionTestSpace({
    adminUrl: pg.adminUrl,
    database: syntheticDatabaseName(),
    passwords: createRolePasswords(),
    batch: syntheticBatch('icmig'),
  })
  const access = await connectAccessStore(
    env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    env.OPTISENSUS_PROJECT_DATABASE_URL!,
  )
  stores.push(access)
  const imports = await connectImportsStore(env.OPTISENSUS_IMPORTS_DATABASE_URL!)
  stores.push(imports)
  const popost = await connectPopostStore(env.OPTISENSUS_PROJECT_DATABASE_URL!)
  stores.push(popost)
  const bundles = imports.bundles
  return { bundles, access, popost, imports }
}

type Setup = Awaited<ReturnType<typeof setup>>
async function editPopost(popost: Setup['popost'], owner: Setup['owner']) {
  const { snapshotDigestOf } = (await load('popost/snapshot')) as typeof import('../src/popost/snapshot.ts')
  const projects = await popost.listProjects(owner)
  const formats = []
  for (const project of projects) {
    const v = await popost.findVersion(owner, project.id, 1)
    assert.ok(v)
    assert.equal(v.snapshot.spec.voice.enabled, false)
    formats.push(v.snapshot.spec.format)
    const scenes = v.snapshot.spec.scenes.map((s) => ({ ...s, heading: '修改镜头' }))
    const snapshot = { ...v.snapshot, spec: { ...v.snapshot.spec, scenes } }
    const version = {
      ...v,
      id: 'ppv_' + randomUUID(),
      version: 2,
      snapshot,
      snapshotDigest: snapshotDigestOf(snapshot),
    }
    assert.ok(
      await popost.updateProjectWithVersion({
        scope: owner,
        popostId: project.id,
        expectedVersion: 1,
        project: { ...project, latestVersion: 2 },
        version,
      }),
    )
    assert.deepEqual(await popost.listRenders(owner, project.id), [])
  }
  assert.deepEqual([...new Set(formats)].sort(), ['graphic', 'video'])
}

test('MIG-010 错摘要、缺成员和未审核文档只保留原件，跨空间不能写入', { timeout: 160000 }, async (t) => {
  const { source, apply, popost, bundles, owner, workbench, scope, request, deps, adapters } = await setup(t)
  const cross = await runOriginalMigration(
    'apply',
    { ...request, scope: { ...scope, workspaceId: 'ws_other' } },
    deps,
    { adapters },
  )
  assert.equal(cross.thisRun.targetsCreated, 0)
  assert.equal(cross.thisRun.rejected, 6)
  await writeFile(join(source, 'remake', 'ic-remake.mp4'), '0000ftypchanged')
  const canvas = { ratio: '9:16', scenes: [{ heading: '未审核', body: '新稿', seconds: 3 }] }
  await writeFile(
    join(source, 'popost', 'ic-popost.zip'),
    buildZip([
      { name: 'canvas.json', data: JSON.stringify(canvas) },
      { name: 'video.json', data: '{"materials":[]}' },
    ]),
  )
  await writeFile(
    join(source, 'popost', 'ic-pages.zip'),
    buildZip([
      { name: 'canvas.json', data: JSON.stringify(canvas) },
      { name: 'social-studio-project.json', data: '{"pages":[{"htmlPath":"pages/p1.html"}]}' },
    ]),
  )
  const report = await apply()
  assert.equal(report.thisRun.targetsCreated, 0)
  assert.equal(report.summary.rawPreserved, 4)
  assert.equal(report.summary.mapped, 2)
  assert.equal(report.summary.missingReferences, 3)
  assert.ok(report.files.every((f) => f.artifactKind === 'raw'))
  assert.ok(!JSON.stringify(report).includes('未审核'))
  assert.deepEqual(await popost.listProjects(owner), [])
  assert.ok((await bundles.list({ ...scope, workbench })).every((row) => row.visibility === 'shared'))
})

test('MIG-010 组合工厂仅按明确 IC 映射写入，分项目回读并复用', { timeout: 160000 }, async (t) => {
  const { request, deps, owner, scope, workbench, bundles, access, popost, imports } = await setup(t)
  const { createProjectAdapters } = (await load(
    'original-migration/project-adapters',
  )) as typeof import('../src/original-migration/project-adapters.ts')
  const adapters = createProjectAdapters({ access, imports, popost })
  const plan = await runOriginalMigration('plan', request, deps)
  const alternate = { ...owner, projectId: 'prj_' + randomUUID() }
  await access.createProject({
    id: alternate.projectId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench,
    name: '另一工程',
  })
  const mappings = plan.units.map((unit) => ({
    workbench,
    sourceKind: unit.kind,
    sourceProjectId: unit.id,
    projectId: owner.projectId,
  }))
  const firstZip = mappings.find((m) => m.sourceKind === 'popost-zip')!
  firstZip.projectId = alternate.projectId
  const apply = (projectMappings: typeof mappings) =>
    runOriginalMigration('apply', { ...request, projectMappings }, deps, { adapters })
  const candidates = await apply([])
  assert.equal(candidates.thisRun.targetsCandidate, 3)
  assert.equal(candidates.thisRun.targetsCreated, 0)
  assert.equal(candidates.summary.rawPreserved, 6)
  await assert.rejects(apply([{ ...firstZip, projectId: 'unknown' }]), /MIGRATION_PROJECT_NOT_AUTHORIZED/u)
  await access.setGrants(scope.workspaceId, scope.userId, { grant: 'viewer' })
  const denied = await apply(mappings)
  assert.equal(denied.thisRun.rejected, 6)
  assert.deepEqual(await popost.listProjects(owner), [])
  assert.deepEqual(await popost.listProjects(alternate), [])
  const user = { ...scope, workbench }
  assert.ok((await bundles.list(user)).every((r) => r.visibility === 'shared'))
  await access.setGrants(scope.workspaceId, scope.userId, { grant: 'member' })
  const first = await apply(mappings)
  assert.deepEqual(first.failures, [])
  assert.equal(first.thisRun.targetsCreated, 3)
  assert.equal(first.summary.mapped, 6)
  const again = await apply(mappings)
  assert.equal(again.thisRun.targetsCreated, 0)
  for (const project of [owner, alternate]) {
    const rows = await popost.listProjects(project)
    assert.equal(rows.length, 1)
    const id = rows[0]!.id
    const unit = first.units.find((u) => u.targets.some((item) => item.id === id))
    assert.equal(mappings.find((m) => m.sourceProjectId === unit?.id)?.projectId, project.projectId)
    assert.equal((await popost.findVersion(project, id, 1))?.snapshot.spec.voice.enabled, false)
    assert.deepEqual(await popost.listRenders(project, id), [])
  }
  const copies = (await bundles.list(user)).filter((r) => r.visibility === 'copy')
  assert.equal(copies.length, 1)
  assert.equal((await bundles.item(user, copies[0]!.id)).revision, 1)
})
