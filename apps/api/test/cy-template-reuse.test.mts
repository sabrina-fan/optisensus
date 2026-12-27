import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { RUNTIME_ENV_KEYS } from '@optisensus/database'
import { bundleFixture, bundleItem } from './support/bundle-fixtures.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'
import { flowAdminRequest } from './support/platform-admin-http.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  createTemplate,
  galleryPath,
  listTasks,
  postTaskRaw,
  readTemplate,
  readTemplateOk,
} from './support/gallery-http-client.mts'
import { templatesPath, updateTemplateRecord } from './support/template-http-client.mts'
import { importStudioBook, updateStudioDraft } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import {
  createDraftWithAudio,
  fetchCreationCatalog,
  planCreation,
} from './support/book-studio-creation-http-support.mts'

import { connectTemplateStore } from '../src/template-store.ts'
import { parseTemplateSnapshot } from '../src/templates/snapshot.ts'

const kind = 'editing-style'

async function publishRelease(ctx: Context, release: string, target: string | null = null) {
  const preview = await flowAdminRequest(ctx, '/v1/admin/bundles/preflight', {
    method: 'POST',
    body: { release },
  })
  assert.equal(preview.status, 200)
  const { digest, targetUserId } = preview.body as { digest: string; targetUserId: string | null }
  assert.equal(targetUserId, target)
  if (target) assert.equal((preview.body as { counts: { personal: number } }).counts.personal, 1)
  const result = await flowAdminRequest(ctx, '/v1/admin/bundles/publish', {
    method: 'POST',
    body: { release, digest, targetUserId },
  })
  assert.equal(result.status, 201)
  return () =>
    flowAdminRequest(ctx, '/v1/admin/bundles/' + release + '/withdraw', { method: 'POST', body: {} })
}

async function replaceRelease(ctx: Context, root: ReturnType<typeof bundleFixture>) {
  const synthetic = await createActiveAccount(ctx, 'synthetic@example.test', '合成样例')
  const privateItem = bundleItem('OPUS-SYNTHETIC', [], 'personal')
  const release = async (version: number) => {
    const item = bundleItem('OPUS-REPLACED')
    const style = { library: 'opus', kind: 'style', family: '漫画', note: '合成说明' + version }
    const payload = { ...style, attachments: { source: item.sources } }
    const entries = [{ ...item, kind: 'cy-style', payload }]
    const target = version === 3 ? synthetic.userId : undefined
    if (target)
      entries.push({
        ...privateItem,
        kind: 'cy-style',
        payload: { ...payload, attachments: { source: privateItem.sources } },
      })
    await publishRelease(ctx, root.release(entries, version, target, 'cy'), target)
    return { entryId: null, name: item.title, ...style }
  }
  const replaced = await release(2)
  const active = await release(3)
  return { replaced, personal: { ...active, name: privateItem.title } }
}

async function publish(
  ctx: Context,
  group: Awaited<ReturnType<typeof createSyntheticGroup>>,
  root: ReturnType<typeof bundleFixture>,
) {
  const item = bundleItem('OPUS-OLD')
  const other = bundleItem('OPUS-BOUND')
  const payload = {
    kind: 'style',
    library: 'opus',
    family: '漫画',
    note: '合成说明',
    attachments: { source: item.sources },
  }
  const earlier = await createTemplate(ctx, group, {
    name: '先于发布的独立模板',
    style: {
      entryId: null,
      name: other.title,
      kind: payload.kind,
      library: payload.library,
      family: payload.family,
      note: payload.note,
    },
    authorization: { status: 'authorized', scope: '自主', licenseId: 'own', expiresAt: null },
    cover: { source: 'illustration', label: '自建' },
  })
  const release = root.release(
    [
      { ...item, kind: 'cy-style', payload },
      { ...other, kind: 'cy-style', payload: { ...payload, attachments: { source: other.sources } } },
    ],
    1,
    undefined,
    'cy',
  )
  const withdraw = await publishRelease(ctx, release)
  const cookie = group.account.cookie
  const list = await ctx.client.request(galleryPath(group).replace(/gallery$/u, 'bundles'), { cookie })
  const { items } = list.body as { items: { id: string; key: string }[] }
  const bound = await createTemplate(ctx, group, { bundleId: items.find((i) => i.key === other.key)!.id })
  const owner = await createSyntheticGroup(ctx, 'origin', 'cy')
  const old = await createTemplate(ctx, owner, { bundleId: items.find((i) => i.key === item.key)!.id })
  return { earlier, bound, old, withdraw }
}

async function editBound(
  ctx: Context,
  group: Awaited<ReturnType<typeof createSyntheticGroup>>,
  bound: Awaited<ReturnType<typeof createTemplate>>,
) {
  const declared = { ...bound.authorization, licenseId: 'local', scope: '修改说明' }
  const edit = (expectedVersion: number, style: typeof bound.style) =>
    updateTemplateRecord(ctx, group, {
      kind,
      templateId: bound.templateId,
      expectedVersion,
      snapshot: { style, cover: bound.cover, preview: null, authorization: declared },
    })
  await edit(1, bound.style)
  return edit(2, { ...bound.style, name: '已绑定修改版' })
}

async function fixture(h: BookStudioApiHarness, root: ReturnType<typeof bundleFixture>) {
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'reuse', 'cy')
  const project = await createNamedProject(ctx, group, '合成测试')
  const { earlier, bound, old, withdraw } = await publish(ctx, group, root)
  const { style, cover, authorization } = old
  const independent = { style: { ...style, note: '独立编写的说明' }, cover, preview: null, authorization }
  const local = await createTemplate(ctx, group, { name: '同名样式独立模板', ...independent })
  const declared = { ...authorization, licenseId: 'local', scope: '自建' }
  const changed = { style: { ...style, name: '旧版本编辑' }, cover, preview: null, authorization: declared }
  // 只在准备期按旧版的平面格式保存两份经核对的合成快照。
  const original = parseTemplateSnapshot(old.snapshot)
  assert.equal(original.snapshotHash, old.snapshotHash)
  const hashes = [old.snapshotHash, parseTemplateSnapshot(changed).snapshotHash]
  const legacy = await connectTemplateStore(h.space.runtimeEnv[RUNTIME_ENV_KEYS.templates]!, {
    async requireActive() {
      assert.fail('历史夹具不应包含新绑定')
    },
    async requireIndependent(snapshot) {
      assert.ok(hashes.includes(parseTemplateSnapshot(snapshot).snapshotHash))
    },
  })
  const input = {
    kind,
    scope: { workspaceId: group.workspaceId, ownerNamespace: group.namespace, workbench: group.workbench },
    createdByUserId: group.account.userId,
  } as const
  const seed = async () => {
    const first = await legacy.create({ ...input, name: '旧模板', snapshot: original.snapshot })
    const clone = await legacy.copy({
      ...input,
      name: '旧派生',
      sourceTemplateId: first.templateId,
      sourceVersion: 1,
    })
    await legacy.update({ ...input, templateId: clone.templateId, expectedVersion: 1, snapshot: changed })
    const derived = await legacy.copy({
      ...input,
      name: '旧修改后跨模板另存',
      sourceTemplateId: clone.templateId,
      sourceVersion: 2,
    })
    return { old: await readTemplateOk(ctx, group, first.templateId), clone, derived }
  }
  let rows
  try {
    rows = await seed()
  } finally {
    await legacy.disconnect()
  }
  const edited = await editBound(ctx, group, bound)
  assert.equal((await withdraw()).status, 200)
  return { earlier, group, project, ...rows, local, independent, declared, bound, edited }
}

type Scene = Awaited<ReturnType<typeof fixture>>
type Context = BookStudioApiHarness['ctx']

function requests(ctx: Context, scene: Scene) {
  const { group, project } = scene
  const cookie = group.account.cookie
  const path = templatesPath(group)
  const write = (url: string, body: Record<string, unknown>, method = 'POST') =>
    ctx.client.request(url, { method, cookie, body })
  const task = (templateId: string, templateVersion = 1) =>
    postTaskRaw(ctx, group, project.id, {
      title: '新取用',
      templateId,
      templateVersion,
      items: [{ itemKey: 'one', label: '合成', binding: { kind: 'none' } }],
    })
  const update = (templateId: string, expectedVersion: number, snapshot: unknown) =>
    write(path + '/' + templateId, { kind, expectedVersion, snapshot }, 'PATCH')
  return { path, write, task, update }
}

async function checkReader(ctx: Context, { group, local, old, independent }: Scene) {
  const viewer = await createActiveAccount(ctx, 'reader@example.test', '合成只读')
  const invitation = await inviteMember(ctx, group.account.cookie, group.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invitation)
  const reader = { ...group, account: viewer }
  assert.deepEqual(await readTemplateOk(ctx, reader, old.templateId), old)
  assert.deepEqual(await readTemplateOk(ctx, reader, local.templateId, { purpose: 'new-run' }), local)
  const path = galleryPath(reader)
  const cookie = viewer.cookie
  const list = await ctx.client.request(path.replace(/gallery$/u, 'bundles'), { cookie })
  assert.equal(list.status, 200)
  assert.deepEqual(
    (list.body as { items: { key: string; version: number }[] }).items.map((i) => [i.key, i.version]),
    [['OPUS-REPLACED', 3]],
  )
  const attempt = await ctx.client.request(path + '/templates', {
    cookie,
    method: 'POST',
    body: { ...independent, name: '只读写入' },
  })
  assertError(attempt, 403, 'ROLE_FORBIDDEN')
}

async function checkBooks(ctx: Context, { group, old, local, project, derived }: Scene) {
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const selectTemplate = (templateId: string) =>
    updateStudioDraft(ctx, group, book.id, draft.id, {
      revision: draft.revision,
      gallery: { projectId: project.id, selection: { kind: 'template', templateId, version: 1 }, files: [] },
    })
  assertError(await selectTemplate(old.templateId), 400, 'BOOK_STYLE_INVALID')
  assertError(await selectTemplate(derived.templateId), 400, 'BOOK_STYLE_INVALID')
  assert.equal((await selectTemplate(local.templateId)).status, 200)
  const { styles } = await fetchCreationCatalog(ctx, group, book.id)
  const sameName = styles.filter((s) => s.name === old.style.name)
  assert.equal(sameName.length, 1)
  assert.ok(!styles.some((s) => s.name === '旧版本编辑'))
  const pick = (id: string) => planCreation(ctx, group, book.id, draft.id, { mode: 'pick', styleIds: [id] })
  assert.equal((await pick(sameName[0]!.id)).status, 200)
  const id = (hash: string) =>
    'CY-' +
    createHash('sha256')
      .update('snapshot:' + hash)
      .digest('hex')
      .slice(0, 24)
  assert.equal(sameName[0]!.id, id(local.snapshotHash))
  assertError(await pick(id(old.snapshotHash)), 400, 'BOOK_CREATION_STYLE_INVALID')
}

async function coldStart(t: TestContext) {
  const root = bundleFixture()
  let prepared
  try {
    const h = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUNDLE_ROOT: root.root } })
    t.after(() => h.stop())
    const scene = await fixture(h, root)
    const styles = await replaceRelease(h.ctx, root)
    prepared = { h, scene, styles }
  } finally {
    root.close()
  }
  // 清退合成资料目录后再启动新进程，不能沿用之前的内存指纹。
  assert.equal(existsSync(root.root), false)
  const { h, scene, styles } = prepared
  const ctx = await h.restart()
  return { ctx, scene, ...styles }
}

const deny = (response: Awaited<ReturnType<typeof postTaskRaw>>) =>
  assertError(response, 403, 'TEMPLATE_UNAUTHORIZED')

async function checkResubmission(t: TestContext, ctx: Context, scene: Scene) {
  const { group, old, bound, declared } = scene
  const { path, write } = requests(ctx, scene)
  await t.test('历史快照原样重提与替换授权重提均不得创建新模板', async () => {
    const { snapshot } = await readTemplateOk(ctx, group, bound.templateId, { version: '1' })
    deny(await write(galleryPath(group) + '/templates', { name: '重提', ...(snapshot as object) }))
    deny(
      await write(path, {
        name: '自报',
        kind,
        snapshot: { ...(snapshot as object), authorization: declared },
      }),
    )
  })
  await t.test('换封面和授权不能洗掉来源', async () => {
    const snapshot = {
      style: old.style,
      cover: { source: 'illustration', label: '新封面' },
      preview: null,
      authorization: declared,
    }
    deny(await write(path, { name: '换封面', kind, snapshot }))
  })
}

test('CY-009 旧随包样式下架后不得重用或转存，自建和历史读取不受影响', { timeout: 120000 }, async (t) => {
  const { ctx, scene, replaced, personal } = await coldStart(t)
  const { group, old, clone, derived, bound, local, independent } = scene
  const { path, write, task, update } = requests(ctx, scene)
  await checkResubmission(t, ctx, scene)
  await t.test('旧行只读，禁止新任务和复制', async () => {
    assert.deepEqual(await readTemplateOk(ctx, group, old.templateId), old)
    deny(await task(old.templateId))
    deny(await write(path + '/' + old.templateId + '/copy', { kind, sourceVersion: 1, name: '撤回后另存' }))
  })
  await t.test('旧链修改版不得借新声明新用或继续派生', async () => {
    deny(await readTemplate(ctx, group, clone.templateId, { version: '2', purpose: 'new-run' }))
    deny(await task(clone.templateId, 2))
    deny(await update(clone.templateId, 2, independent))
  })
  await t.test('改写后跨模板另存的无绑定历史快照不能再用', async () => {
    deny(await task(derived.templateId))
    deny(await write(path, { name: '重提衍生', kind, snapshot: derived.snapshot }))
  })
  await t.test('被撤回的新绑定版本和自建模板都不能写入下架内容', async () => {
    deny(await update(bound.templateId, 3, independent))
    deny(await write(path, { name: '重提新版派生', kind, snapshot: scene.edited.snapshot }))
    deny(await update(local.templateId, 1, old.snapshot))
  })
  await t.test('同名同封面同授权字段但独立内容可用', async () => {
    assert.equal((await task(local.templateId)).status, 201)
    assert.equal((await listTasks(ctx, group, scene.project.id)).length, 1)
  })
  await t.test('发布之前已有的独立同内容版本仍可用', async () => {
    assert.equal((await task(scene.earlier.templateId)).status, 201)
  })
  await t.test('清单清退后只读权限不变，已替代原件不能重提', async () => {
    await checkReader(ctx, scene)
    deny(await write(path, { kind, name: '重提替代版', snapshot: { ...independent, style: replaced } }))
  })
  await t.test('其他身份的合成个人条目不参与共享原件判断', async () => {
    const created = await createTemplate(ctx, group, {
      ...independent,
      style: personal,
      name: '清退后独立新建',
    })
    assert.deepEqual(await readTemplateOk(ctx, group, created.templateId, { purpose: 'new-run' }), created)
  })
  await t.test('图书创作目录和指定风格仅可选独立内容', () => checkBooks(ctx, scene))
})
