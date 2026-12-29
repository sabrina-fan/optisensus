import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import type { MigrationReport } from '../src/original-migration/index.ts'

const load = (name: string): Promise<unknown> =>
  import(new URL('../dist/' + name + '.js', import.meta.url).href)
const { connectAccessStore } = (await load('access-store')) as typeof import('../src/access-store.ts')
const { connectImportsStore } = (await load('imports-store')) as typeof import('../src/imports-store.ts')
const { ImportsService } = (await load('imports.service')) as typeof import('../src/imports.service.ts')
const { importRecordView } = (await load('imports-view')) as typeof import('../src/imports-view.ts')
const { ArtifactStore, LocalObjectStorePlatform, runOriginalMigration } = (await load(
  'original-migration/index',
)) as typeof import('../src/original-migration/index.ts')
const { createCyStudioAdapter, readCyStudioImport, readCyStudioMedia } = (await load(
  'original-migration/cy-studio-adapter',
)) as typeof import('../src/original-migration/cy-studio-adapter.ts')

const scope = {
  workspaceId: 'ws-synthetic',
  ownerNamespace: 'ns-other',
  ownerNamespaces: { cy: 'ns-cy' },
  userId: 'actor-synthetic',
}
const target = { workspaceId: scope.workspaceId, ownerNamespace: 'ns-cy', workbench: 'cy' as const }
const film = Buffer.from('synthetic film')
const srt = '1\n00:00:00,000 --> 00:00:01,000\n海面\n'

async function fixture(source: string) {
  for (const name of ['a', 'b', 'copy']) {
    const dir = join(source, name, '.studio-projects', 'sample')
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, 'project.json'),
      JSON.stringify({
        module: 'book',
        id: 'studio',
        job: 'history',
        revision: 2,
        captions: [{ from: 0, to: 30, text: '海面' }],
        fps: 30,
        frames: 30,
        clips: [{ file: '../other.mp4', length: 30 }],
        props: { local: '/private/hidden' },
      }),
    )
    await writeFile(join(dir, 'original.mp4'), film)
    await writeFile(join(dir, 'source.tsx'), name === 'b' ? 'other inert bytes' : 'inert bytes')
  }
  const dir = join(source, 'jobs', 'history')
  await mkdir(join(dir, 'inputs'), { recursive: true })
  await mkdir(join(dir, 'remotion'))
  await writeFile(
    join(dir, 'job.json'),
    JSON.stringify({
      id: 'history',
      status: 'done',
      editorProject: 'studio',
      input: { script: 'script.txt' },
      final: 'final.mp4',
      finalSrt: 'final.srt',
    }),
  )
  await writeFile(join(dir, 'inputs/script.txt'), '合成文稿')
  await writeFile(
    join(dir, 'remotion/data.json'),
    JSON.stringify({ frames: 30, fps: 30, captions: [{ from: 0, to: 30, text: '海面' }] }),
  )
  await writeFile(
    join(dir, 'transcript.json'),
    JSON.stringify({
      segments: [{ text: '海面', start: 0, end: 1, words: [{ start: 0, end: 1, text: '海面' }] }],
    }),
  )
  await writeFile(join(dir, 'final.mp4'), film)
  await writeFile(join(dir, 'final.srt'), srt)
  await writeFile(join(dir, 'credentials.json'), JSON.stringify({ password: 'fixture-marker' }))
}

type Stores = {
  access: Awaited<ReturnType<typeof connectAccessStore>>
  imports: Awaited<ReturnType<typeof connectImportsStore>>
}

async function publicDetail(stores: Stores, id: string) {
  const service: unknown = Reflect.construct(ImportsService, [
    undefined,
    undefined,
    undefined,
    { store: () => stores.imports },
    {
      authorizeScope: (workspace: string, workbench: string, _cookie: unknown, permission: string) => {
        assert.deepEqual([workspace, workbench, permission], [scope.workspaceId, 'cy', 'read_import'])
        return target
      },
    },
  ])
  assert.ok(service instanceof ImportsService)
  return service.getImport({ ...target, cookieHeader: undefined }, id)
}

async function verifyStored(
  stores: Stores,
  report: MigrationReport,
  artifacts: InstanceType<typeof ArtifactStore>,
) {
  const projects = new Set<string>()
  const changed = new ArtifactStore('unused')
  changed.read = async () => Buffer.from('tampered bytes')
  for (const mapping of report.mappings) {
    const id = mapping.targetId
    const row = await stores.imports.importById(id, target)
    assert.ok(row)
    assert.deepEqual(await publicDetail(stores, id), {
      status: 200,
      body: { status: 'ok', import: importRecordView(row) },
    })
    const project = row.projectId
    projects.add(project)
    const read = (key: string) => readCyStudioMedia(stores, scope, project, id, { artifacts, key })
    const snapshot = await readCyStudioImport(stores, scope, project, id)
    assert.ok(snapshot)
    assert.ok(!('files' in snapshot) && !('assets' in snapshot))
    assert.equal(snapshot.executable, false)
    assert.equal(snapshot.editable, false)
    assert.doesNotMatch(JSON.stringify(row.snapshot), /private|fixture-marker|inert bytes/u)
    assert.doesNotMatch(JSON.stringify(importRecordView(row)), /合成文稿|海面|private|fixture-marker/u)
    assert.doesNotMatch(JSON.stringify(snapshot), /private|fixture-marker|inert bytes/u)
    assert.equal(await readCyStudioImport(stores, { ...scope, userId: 'stranger' }, project, id), null)
    assert.equal(await readCyStudioImport(stores, scope, 'wrong', id), null)
    assert.equal(await stores.imports.importById(id, { ...target, ownerNamespace: 'ns-wrong' }), null)
    const data = snapshot.content as {
      words: { text: string }[]
      manuscript: string
      outputs: { video: string; subtitles: string }
      timeline: { frames: number }
      original: string
    }
    assert.equal(data.timeline.frames, 30)
    if (snapshot.kind === 'cy-job') {
      assert.equal(data.words[0]?.text, '海面')
      assert.equal(data.manuscript, '合成文稿')
      assert.deepEqual(await read(data.outputs.video), film)
      assert.equal(
        await readCyStudioMedia(stores, scope, project, id, { artifacts: changed, key: data.outputs.video }),
        null,
      )
      assert.deepEqual(await read(data.outputs.subtitles), Buffer.from(srt))
    } else {
      assert.deepEqual(await read(data.original), film)
      assert.equal(await read('unknown'), null)
    }
  }
  assert.equal(projects.size, 3)
}

async function exercise(root: string, stores: Stores) {
  const source = join(root, 'source')
  await fixture(source)
  const paths = {
    ledgerFile: join(root, 'ledger'),
    artifactsDir: join(root, 'archive'),
    objectStoreDir: join(root, 'objects'),
  }
  const request = { sources: [source], scope, paths }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  const adapter = createCyStudioAdapter({
    ...stores,
    projectIdFor: ({ unit }) => {
      if (unit.kind === 'cy-job') return 'prj_history'
      return unit.directory?.includes('/b/') ? 'prj_second' : 'prj_first'
    },
  })
  const options = { adapters: { 'cy-studio-project': adapter, 'cy-job': adapter } }
  const deps = { platform, ...stores }
  try {
    const denied = await runOriginalMigration('apply', { ...request, batchId: 'denied' }, deps, options)
    assert.equal(denied.thisRun.targetsCreated, 0)
    assert.equal(denied.thisRun.rejected, 15)
    for (const id of ['prj_history', 'prj_second', 'prj_first'])
      await stores.access.createProject({ ...target, id, name: '授权测试' })
    const run = (action: 'apply' | 'verify' | 'rollback') =>
      runOriginalMigration(action, request, deps, options)
    const first = await run('apply')
    assert.deepEqual(first.failures, [])
    assert.equal(first.thisRun.targetsCreated, 3)
    assert.equal(first.thisRun.targetsCandidate, 0)
    assert.equal(first.thisRun.credentialsExcluded, 1)
    assert.equal(first.files.length, 16)
    assert.ok(first.summary.missingReferences > 0)
    assert.doesNotMatch(JSON.stringify(first), /fixture-marker|合成文稿|海面|\/private\/hidden/u)
    const artifacts = new ArtifactStore(paths.artifactsDir)
    await verifyStored(stores, first, artifacts)
    const again = await run('apply')
    assert.equal(again.thisRun.targetsCreated, 0)
    assert.equal(again.thisRun.targetsReused, 3)
    const verified = await run('verify')
    assert.equal(
      verified.checks.every((check) => check.status === 'passed'),
      true,
    )
    assert.equal(verified.checks.find((check) => check.id === 'target_cy_studio_imports')?.actual, 3)
    const rolled = await run('rollback')
    assert.equal(rolled.rollback?.removed, 0)
    await verifyStored(stores, first, artifacts)
  } finally {
    platform.close()
  }
}

test('MIG-005 授权项目回读、同 ID 副本差异、重入、隔离与保守回滚', { timeout: 180000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'cy-studio-'))
  const container = await startTestPostgres()
  const clients: { disconnect(): Promise<void> }[] = []
  try {
    const { runtimeEnv: env } = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('cystudio'),
    })
    const access = await connectAccessStore(
      env.OPTISENSUS_IDENTITY_DATABASE_URL!,
      env.OPTISENSUS_PROJECT_DATABASE_URL!,
    )
    clients.push(access)
    const imports = await connectImportsStore(env.OPTISENSUS_IMPORTS_DATABASE_URL!)
    clients.push(imports)
    await exercise(root, { access, imports })
  } finally {
    await Promise.allSettled(clients.map((c) => c.disconnect()))
    await container.stop()
    await rm(root, { force: true, recursive: true })
  }
})
