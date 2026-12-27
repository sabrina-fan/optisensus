import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bundleFixture, bundleItem } from './support/bundle-fixtures.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { flowAdminRequest } from './support/platform-admin-http.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  createTask,
  createTemplate,
  galleryPath,
  listTasks,
  postTaskRaw,
  readTaskOk,
  readTemplate,
  readTemplateOk,
} from './support/gallery-http-client.mts'
import {
  createTemplateRecord,
  copyTemplateRecord,
  templatesPath,
  updateTemplateRecord,
} from './support/template-http-client.mts'
import { importStudioBook, updateStudioDraft } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import {
  createDraftWithAudio,
  fetchCreationCatalog,
  planCreation,
} from './support/book-studio-creation-http-support.mts'
import type { FlowContext } from './support/identity-http-fixtures.mts'

async function publish(ctx: FlowContext, root: ReturnType<typeof bundleFixture>, version: number) {
  const item = bundleItem('OPUS-SYN')
  const payload = {
    kind: 'style',
    library: 'opus',
    family: '漫画',
    note: '合成',
    attachments: { source: item.sources },
  }
  const release = root.release([{ ...item, kind: 'cy-style', payload }], version, undefined, 'cy')
  const post = (action: string, body: Record<string, unknown>) =>
    flowAdminRequest(ctx, '/v1/admin/bundles/' + action, { method: 'POST', body })
  const review = await post('preflight', { release })
  assert.equal(review.status, 200)
  const { digest, targetUserId } = review.body as { digest: string; targetUserId: null }
  assert.equal((await post('publish', { release, digest, targetUserId })).status, 201)
  return async () => assert.equal((await post(release + '/withdraw', {})).status, 200)
}

function taskInput(templateId: string, templateVersion = 1) {
  return {
    title: '合成图鉴任务',
    templateId,
    templateVersion,
    items: [{ itemKey: 'one', label: '合成', binding: { kind: 'none' } }],
  }
}

async function setup(ctx: FlowContext, root: ReturnType<typeof bundleFixture>) {
  const group = await createSyntheticGroup(ctx, 'freeze-cy', 'cy')
  const { id: projectId } = await createNamedProject(ctx, group, '合成工程')
  const withdraw = await publish(ctx, root, 1)
  const cookie = group.account.cookie
  const path = galleryPath(group).replace(/gallery$/u, 'bundles')
  const list = await ctx.client.request(path, { cookie })
  const bundleId = (list.body as { items: { id: string }[] }).items[0]!.id
  const template = await createTemplate(ctx, group, { bundleId })
  const task = await createTask(ctx, group, projectId, taskInput(template.templateId))
  const copy = await ctx.client.request(path + '/' + bundleId + '/copy', {
    cookie,
    method: 'POST',
    body: { requestId: 'private-copy' },
  })
  assert.equal(copy.status, 200)
  const copyId = (copy.body as { item: { id: string } }).item.id
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const selection = { kind: 'template', templateId: template.templateId, version: 1 }
  const patch = (revision: number, selected: unknown) =>
    updateStudioDraft(ctx, group, book.id, draft.id, {
      revision,
      gallery: { projectId, selection: selected, files: [] },
    })
  assert.equal((await patch(draft.revision, selection)).status, 200)
  return { group, projectId, template, task, withdraw, path, copyId, bundleId, book, draft, selection }
}

type Scene = Awaited<ReturnType<typeof setup>>

async function createVariants(ctx: FlowContext, { group, template }: Scene) {
  const { templateId, authorization, cover, style } = template
  const clone = await copyTemplateRecord(ctx, group, {
    kind: 'editing-style',
    sourceVersion: 1,
    templateId,
    name: '从原件另存',
  })
  const changed = {
    style: { ...style, name: '替换名字' },
    cover,
    preview: null,
    authorization: { ...authorization, licenseId: 'local', scope: '修改' },
  }
  await updateTemplateRecord(ctx, group, {
    kind: 'editing-style',
    templateId: clone.templateId,
    expectedVersion: 1,
    snapshot: changed,
  })
  const local = await createTemplate(ctx, group, {
    name: '独立模板',
    authorization,
    cover,
    style: { ...style, name: '独立风格' },
  })
  const fake = await createTemplateRecord(ctx, group, {
    kind: 'editing-style',
    name: '普通 JSON 快照',
    snapshot: {
      versionId: 'tmv_fake',
      bundleEntryId: authorization.licenseId,
      snapshot: template.snapshot,
    },
  })
  return { clone, local, fake }
}

type Variants = Awaited<ReturnType<typeof createVariants>>

async function checkTasks(ctx: FlowContext, scene: Scene, { clone, local, fake }: Variants) {
  const { group, projectId, template, task, path, copyId, bundleId } = scene
  const { templateId } = template
  const cookie = group.account.cookie
  assert.equal((await ctx.client.request(path + '/' + bundleId, { cookie })).status, 404)
  assert.equal((await ctx.client.request(path + '/' + copyId, { cookie })).status, 200)
  assert.deepEqual(await readTaskOk(ctx, group, projectId, task.taskId), task)
  assert.deepEqual(await readTemplateOk(ctx, group, templateId), template)
  const submit = (id: string, version = 1) => postTaskRaw(ctx, group, projectId, taskInput(id, version))
  assertError(await submit(templateId), 403, 'TEMPLATE_UNAUTHORIZED')
  assertError(await submit(clone.templateId), 403, 'TEMPLATE_UNAUTHORIZED')
  assertError(await submit(clone.templateId, 2), 403, 'TEMPLATE_UNAUTHORIZED')
  assert.equal((await listTasks(ctx, group, projectId)).length, 1)
  assertError(
    await readTemplate(ctx, group, templateId, { purpose: 'new-run' }),
    403,
    'TEMPLATE_UNAUTHORIZED',
  )
  assertError(
    await ctx.client.request(
      templatesPath(group) + '/' + templateId + '?kind=editing-style&version=1&purpose=new-run',
      { cookie },
    ),
    403,
    'TEMPLATE_UNAUTHORIZED',
  )

  assertError(
    await ctx.client.request(templatesPath(group) + '/' + templateId + '/copy', {
      method: 'POST',
      cookie,
      body: { kind: 'editing-style', sourceVersion: 1, name: '撤回后新复制' },
    }),
    403,
    'TEMPLATE_UNAUTHORIZED',
  )
  const raw = await ctx.client.request(
    templatesPath(group) + '/' + fake.templateId + '?kind=editing-style&version=1&purpose=new-run',
    { cookie },
  )
  assert.equal(raw.status, 200)
  assert.deepEqual((raw.body as { template: unknown }).template, fake)
  assert.equal((await submit(local.templateId)).status, 201)
}

async function checkBook(
  ctx: FlowContext,
  root: ReturnType<typeof bundleFixture>,
  scene: Scene,
  { local }: Variants,
) {
  const {
    group,
    projectId,
    book,
    draft,
    selection,
    template: { style, templateId },
  } = scene
  const patch = (s: unknown) =>
    updateStudioDraft(ctx, group, book.id, draft.id, {
      revision: draft.revision + 1,
      gallery: { projectId, selection: s, files: [] },
    })
  assertError(await patch(selection), 400, 'BOOK_STYLE_INVALID')
  assertError(
    await patch({ kind: 'task', taskId: scene.task.taskId, itemKey: 'one' }),
    400,
    'BOOK_STYLE_INVALID',
  )
  assert.equal((await patch({ ...selection, templateId: local.templateId })).status, 200)
  const { styles } = await fetchCreationCatalog(ctx, group, book.id)
  const independent = styles.find((s) => s.name === '独立风格')
  assert.ok(independent)
  assert.ok(!styles.some((s) => s.name === '替换名字' || s.name === style.name))
  const pick = (id: string) => planCreation(ctx, group, book.id, draft.id, { mode: 'pick', styleIds: [id] })
  assert.equal((await pick(independent.id)).status, 200)
  assertError(await pick('OPUS-SYN'), 400, 'BOOK_CREATION_STYLE_INVALID')
  await publish(ctx, root, 2)
  assert.equal((await pick('OPUS-SYN')).status, 200)
  assertError(await postTaskRaw(ctx, group, projectId, taskInput(templateId)), 403, 'TEMPLATE_UNAUTHORIZED')

  const revoke = await ctx.client.request('/v1/workspaces/' + group.workspaceId + '/entitlements/cy', {
    method: 'DELETE',
    cookie: group.account.cookie,
  })
  assert.equal(revoke.status, 200)
  assert.equal((await pick('OPUS-SYN')).status, 403)
  assert.equal((await postTaskRaw(ctx, group, projectId, taskInput(local.templateId))).status, 403)
}

test(
  'CY-009 撤回只阻止依赖原件的新引用，保留已冻结任务、个人副本和自建风格',
  { timeout: 120000 },
  async (t) => {
    const root = bundleFixture()
    t.after(() => root.close())
    const h = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUNDLE_ROOT: root.root } })
    t.after(() => h.stop())
    const scene = await setup(h.ctx, root)
    const variants = await createVariants(h.ctx, scene)
    await scene.withdraw()
    const ctx = await h.restart()
    await checkTasks(ctx, scene, variants)
    await checkBook(ctx, root, scene, variants)
  },
)
