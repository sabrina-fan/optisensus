import assert from 'node:assert/strict'
import { adminSqlExecute } from '@optisensus/database'
import type { ApiResponse } from './identity-http-client.mts'
import { assertJmError, jmSend, taskOf } from './jm-http-flow.mts'
import { syntheticPng } from './jm-006-http-fixtures.mts'
import { sendReferenceUpload } from './jm-008-reference-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  applyLibraryTo,
  copyAppearance,
  createParkTask,
  editPrompt,
  promptView,
  readTask,
  taskPathOf,
  type Jm015Base,
} from './jm-015-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'

type AppearanceBody = {
  task_id: string
  task_version: number
  references: {
    person: Record<string, unknown> | null
    product: Record<string, unknown> | null
    wardrobe: Record<string, unknown> | null
  }
  appearance_copies: {
    copy_id: string
    source_task_id: string
    target_task_id: string
    prompt_history: Record<string, unknown>[]
    budget: Record<string, unknown>
    source_references: unknown[]
    target_references: unknown[]
    segment_map: Record<string, unknown>[]
  }[]
}

function readReferences(base: Jm015Base, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', taskPathOf(base, taskId, '/references'))
}

function referencesOf(response: ApiResponse): AppearanceBody {
  assert.equal(response.status, 200, `参考状态响应异常: ${response.text}`)
  const body = response.body as AppearanceBody & { status?: string }
  assert.equal(body.status, 'ok')
  return body
}

async function uploadProductReference(base: Jm015Base, taskId: string, version: number): Promise<string> {
  const uploaded = await sendReferenceUpload(
    { ...base, simulator: base.simulator, mediaSimulator: base.mediaSimulator } as never,
    taskId,
    'product',
    {
      expectedVersion: version,
      fileName: '产品参考.png',
      contentType: 'image/png',
      bytes: syntheticPng(400, 400, [210, 150, 90]),
      crop: { x: 20, y: 20, width: 300, height: 300 },
    },
  )
  assert.equal(uploaded.response.status, 200, `上传产品参考异常: ${uploaded.response.text}`)
  const body = uploaded.response.body as { reference: { processed: { platform_version_id: string } } }
  return body.reference.processed.platform_version_id
}

async function sourceWithReference(base: Jm015Base): Promise<{ task: JmTaskView; processedVersion: string }> {
  const created = await createParkTask(base, {
    name: '源公园任务',
    wardrobe: '米白色外套',
  })
  const applied = await applyLibraryTo(base, created.id)
  const prompted = taskOf(
    await editPrompt(base, created.id, {
      expectedVersion: applied.task.version,
      edits: [{ index: 1, text: '源任务手改提示词' }],
    }),
    200,
  )
  const processedVersion = await uploadProductReference(base, created.id, prompted.version)
  await adminSqlExecute(base.adminUrl, `UPDATE "business"."jm_tasks" SET spent = 50 WHERE id = $1`, [
    created.id,
  ])
  return { task: await readTask(base, created.id), processedVersion }
}

function assertChildSegments(source: JmTaskView, child: JmTaskView): void {
  assert.equal(child.segments.length, 2)
  for (const [index, segment] of child.segments.entries()) {
    assert.equal(segment.text, source.segments[index]?.text)
    assert.equal(segment.duration, source.segments[index]?.duration)
    assert.equal(segment.status, 'draft')
    assert.equal(segment.cost, 0)
    assert.equal(segment.file, null)
    assert.equal('prompt_override' in segment, false)
  }
}

async function assertChildTask(base: Jm015Base, source: JmTaskView, child: JmTaskView): Promise<void> {
  assert.notEqual(child.id, source.id)
  assert.equal(child.name, '公园换装副本')
  assert.equal(child.kind, 'narration')
  assert.equal(child.version, 1)
  assert.equal(child.spent, 0)
  assert.equal(child.budget, source.budget)
  assert.equal(child.script, source.script)
  assert.equal(child.wardrobe, '红色外套')
  assert.equal(child.scene, '湖边夕阳')
  assert.equal(child.shooting_mode, 'selfie')
  assertChildSegments(source, child)
  assert.equal(child.media.person?.sha256, source.media.person?.sha256)
  assert.equal(child.media.voice?.sha256, source.media.voice?.sha256)
  const prompts = await promptView(base, child.id)
  const body = prompts.body as {
    segments: { prompt: string; prompt_override: string | null; is_custom: boolean }[]
    prompt_history: unknown[]
  }
  assert.equal(body.segments[0]?.is_custom, false)
  assert.equal(body.segments[0]?.prompt_override, null)
  assert.notEqual(body.segments[0]?.prompt, '源任务手改提示词')
  assert.equal(body.prompt_history.length, 0)
}

async function assertCopiedReferences(
  base: Jm015Base,
  source: JmTaskView,
  child: JmTaskView,
  processedVersion: string,
): Promise<void> {
  const refs = referencesOf(await readReferences(base, child.id))
  const product = refs.references.product as Record<string, unknown>
  assert.equal(product.status, 'active')
  assert.equal(product.revision, 1)
  const processed = product.processed as Record<string, unknown>
  assert.equal(processed.platform_version_id, processedVersion)
  const history = product.history as Record<string, unknown>[]
  assert.equal(history[0]?.event, 'copied_from')
  assert.equal(history[0]?.source_task_id, source.id)
  assert.equal(refs.appearance_copies.length, 1)
  const copy = refs.appearance_copies[0]!
  assert.equal(copy.source_task_id, source.id)
  assert.equal(copy.target_task_id, child.id)
  assert.deepEqual(copy.prompt_history, [])
  assert.deepEqual(copy.budget, {
    source_budget: source.budget,
    source_spent: 50,
    target_budget: source.budget,
    target_spent: 0,
    relation: 'copied_without_charge',
  })
  assert.equal(copy.source_references.length, 1)
  assert.equal(copy.target_references.length, 1)
}

async function assertSourceUnchanged(base: Jm015Base, source: JmTaskView): Promise<void> {
  const after = await readTask(base, source.id)
  assert.equal(after.version, source.version)
  assert.equal(after.name, source.name)
  assert.equal(after.spent, 50)
  assert.equal(after.wardrobe, source.wardrobe)
  const prompts = (await promptView(base, source.id)).body as {
    segments: { prompt_override: string | null; is_custom: boolean }[]
    prompt_history: unknown[]
  }
  assert.equal(prompts.segments[0]?.prompt_override, '源任务手改提示词')
  assert.equal(prompts.segments[0]?.is_custom, true)
  assert.equal(prompts.prompt_history.length, 1)
  const refs = referencesOf(await readReferences(base, source.id))
  assert.equal((refs.references.product as Record<string, unknown>).status, 'active')
  assert.equal(refs.appearance_copies.length, 0)
}

async function runValidCopy(base: Jm015Base): Promise<void> {
  const { task: source, processedVersion } = await sourceWithReference(base)
  const response = await copyAppearance(base, source.id, {
    expectedVersion: source.version,
    name: '公园换装副本',
    wardrobe: '红色外套',
    scene: '湖边夕阳',
    shooting_mode: 'selfie',
  })
  assert.equal(response.status, 201, `复制换装响应异常: ${response.text}`)
  const child = taskOf(response, 201)
  await assertChildTask(base, source, child)
  await assertCopiedReferences(base, source, child, processedVersion)
  await assertSourceUnchanged(base, source)
}

async function assertUnauthorizedReferenceSkipped(base: Jm015Base): Promise<void> {
  const created = await createParkTask(base, { name: '越权参考源任务' })
  const applied = await applyLibraryTo(base, created.id)
  await uploadProductReference(base, created.id, applied.task.version)
  const foreignVersion = base.platform.seedUnregisteredVersion({
    ownerNamespace: `jm015-foreign-${Date.now()}`,
    bytes: Buffer.from('foreign-product-bytes', 'utf8'),
    contentType: 'image/png',
    fileName: 'foreign.png',
  })
  await adminSqlExecute(
    base.adminUrl,
    `UPDATE "business"."jm_task_references" SET processed = jsonb_set(processed, '{platform_version_id}', to_jsonb($2::text)) WHERE task_id = $1 AND role = 'product'`,
    [created.id, foreignVersion],
  )
  const source = await readTask(base, created.id)
  const copied = await copyAppearance(base, source.id, {
    expectedVersion: source.version,
    name: '跳过越权参考副本',
  })
  assert.equal(copied.status, 201, `复制换装响应异常: ${copied.text}`)
  const child = taskOf(copied, 201)
  const refs = referencesOf(await readReferences(base, child.id))
  assert.equal(refs.references.product, null)
  for (const segment of child.segments) {
    const deps = segment.reference_dependencies as Record<string, unknown> | undefined
    assert.equal(deps?.product, undefined)
  }
  assert.equal(source.version, (await readTask(base, source.id)).version)
}

async function assertCopyAccessErrors(base: Jm015Base, source: JmTaskView): Promise<void> {
  assertJmError(
    await copyAppearance(base, source.id, { expectedVersion: source.version - 1 }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM-015 复制另一项目')
  const crossProjectPath = taskPathOf(base, source.id, '/copy-appearance').replace(
    `/projects/${base.project.id}/`,
    `/projects/${otherProject.id}/`,
  )
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', crossProjectPath, { expectedVersion: source.version }),
    base.group,
    403,
    'PROJECT_FORBIDDEN',
  )
  const viewer = await createActiveAccount(
    base.ctx,
    `jm-015-copy-viewer-${Date.now()}@example.test`,
    '复制只读',
  )
  const invitation = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitation)
  const viewerCopy = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${source.id}/copy-appearance`,
    { method: 'POST', cookie: viewer.cookie, body: { expectedVersion: source.version } },
  )
  assert.equal(viewerCopy.status, 403, `只读成员复制应被拒绝: ${viewerCopy.text}`)
}

export async function runCopyScenario(base: Jm015Base): Promise<void> {
  await runValidCopy(base)
  await assertUnauthorizedReferenceSkipped(base)
  const source = await readTask(base, (await createParkTask(base, { name: '复制权限源' })).id)
  await assertCopyAccessErrors(base, source)
}
