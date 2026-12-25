import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { assertJmError, jmSend, taskOf } from './jm-http-flow.mts'
import { syntheticPng } from './jm-006-http-fixtures.mts'
import { sendReferenceUpload } from './jm-008-reference-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  applyLibraryTo,
  createParkTask,
  editPrompt,
  exportEditScript,
  readTask,
  taskPathOf,
  type Jm015Base,
} from './jm-015-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'

type ExportSegment = {
  index: number
  text: string
  duration: number
  prompt: string
  prompt_override: string | null
  auto_prompt: string
  is_custom: boolean
}

type ExportBody = {
  status: string
  schema_version: string
  file_name: string
  export: {
    schema_version: string
    exported_at: string
    task_id: string
    task_version: number
    round: { number: number; key: string }
    task_name: string
    kind: string
    script: string
    scene: string
    speed: number
    budget: number
    spent: number
    planned_segments: ExportSegment[]
    prompts: { custom_count: number; history: Record<string, unknown>[] }
    references: Record<string, unknown>[]
    media: { person?: { sha256: string }; voice?: { sha256: string } }
    budget_summary: { limit: number; spent: number; remaining: number; requests: unknown[] }
    history: unknown[]
  }
}

async function setupExportTask(base: Jm015Base): Promise<JmTaskView> {
  const created = await createParkTask(base, { name: '剪辑稿导出任务', budget: 450 })
  const applied = await applyLibraryTo(base, created.id)
  const prompted = taskOf(
    await editPrompt(base, created.id, {
      expectedVersion: applied.task.version,
      edits: [{ index: 2, text: '第二段手改提示词' }],
    }),
    200,
  )
  const uploaded = await sendReferenceUpload(
    { ...base, mediaSimulator: base.mediaSimulator } as never,
    created.id,
    'product',
    {
      expectedVersion: prompted.version,
      fileName: '产品参考.png',
      contentType: 'image/png',
      bytes: syntheticPng(400, 400, [120, 180, 90]),
      crop: { x: 20, y: 20, width: 300, height: 300 },
    },
  )
  assert.equal(uploaded.response.status, 200, `上传参考异常: ${uploaded.response.text}`)
  return readTask(base, created.id)
}

function exportOf(response: ApiResponse): ExportBody {
  assert.equal(response.status, 200, `剪辑稿导出响应异常: ${response.text}`)
  const body = response.body as ExportBody
  assert.equal(body.status, 'ok')
  assert.equal(body.schema_version, 'jm.edit-script.export.v1')
  assert.equal(body.export.schema_version, 'jm.edit-script.export.v1')
  assert.ok(body.file_name.length > 0)
  assert.equal(typeof body.export.exported_at, 'string')
  return body
}

async function assertExportConsistency(base: Jm015Base, task: JmTaskView): Promise<ExportBody> {
  const response = await exportEditScript(base, task.id)
  const body = exportOf(response)
  const exported = body.export
  assert.equal(exported.task_id, task.id)
  assert.equal(exported.task_version, task.version)
  assert.equal(exported.task_name, task.name)
  assert.equal(exported.kind, task.kind)
  assert.equal(exported.script, task.script)
  assert.equal(exported.scene, task.scene)
  assert.equal(exported.speed, task.speed)
  assert.equal(exported.budget, task.budget)
  assert.equal(exported.spent, task.spent)
  assert.deepEqual(exported.round, { number: 1, key: 'r1' })
  assert.equal(exported.media.person?.sha256, task.media.person?.sha256)
  assert.equal(exported.media.voice?.sha256, task.media.voice?.sha256)
  assert.deepEqual(exported.budget_summary, {
    limit: 450,
    spent: 0,
    remaining: 450,
    requests: [],
  })
  assert.equal(exported.planned_segments.length, 2)
  assert.deepEqual(
    exported.planned_segments.map((segment) => [segment.text, segment.duration]),
    task.segments.map((segment) => [segment.text, segment.duration]),
  )
  assert.equal(exported.planned_segments[1]?.prompt_override, '第二段手改提示词')
  assert.equal(exported.planned_segments[1]?.is_custom, true)
  assert.equal(exported.prompts.custom_count, 1)
  assert.equal(exported.prompts.history.length, 1)
  assert.equal(exported.references.length, 1)
  const reference = exported.references[0]!
  assert.equal(reference.role, 'product')
  assert.equal(reference.revision, 1)
  assert.equal(reference.status, 'active')
  assert.equal(typeof reference.sha256, 'string')
  for (const forbidden of [
    'platform_version_id',
    'platformVersionId',
    'holder_id',
    'holderId',
    'ownerNamespace',
    'owner_namespace',
    'workspaceId',
    'workspace_id',
    'createdByUserId',
    'actorUserId',
    'credentialAlias',
    'allowedProjects',
    'objectKey',
    'object_key',
  ]) {
    assert.ok(!response.text.includes(forbidden), `剪辑稿导出不得包含 ${forbidden}`)
  }
  assert.ok(!response.text.includes(base.group.namespace))
  assert.ok(!response.text.includes(base.group.account.userId))
  return body
}

async function assertPromptsConsistent(
  base: Jm015Base,
  task: JmTaskView,
  exported: ExportBody,
): Promise<void> {
  const promptsResponse = await jmSend(base.ctx, base.group, 'GET', taskPathOf(base, task.id, '/prompts'))
  assert.equal(promptsResponse.status, 200, promptsResponse.text)
  const prompts = promptsResponse.body as {
    segments: { prompt: string; prompt_override: string | null; auto_prompt: string; is_custom: boolean }[]
  }
  for (const [index, segment] of exported.export.planned_segments.entries()) {
    const saved = prompts.segments[index]
    assert.ok(saved)
    assert.equal(segment.prompt, saved.prompt)
    assert.equal(segment.prompt_override, saved.prompt_override)
    assert.equal(segment.auto_prompt, saved.auto_prompt)
    assert.equal(segment.is_custom, saved.is_custom)
  }
}

async function assertExportAccess(base: Jm015Base, task: JmTaskView): Promise<void> {
  const viewer = await createActiveAccount(
    base.ctx,
    `jm-015-export-viewer-${Date.now()}@example.test`,
    '导出只读',
  )
  const invitation = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitation)
  const viewerExport = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${task.id}/edit-script`,
    { method: 'GET', cookie: viewer.cookie },
  )
  const body = exportOf(viewerExport)
  assert.equal(body.export.task_id, task.id)
  assert.equal(body.export.task_version, task.version)
  assert.ok(!viewerExport.text.includes(base.group.namespace))
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM-015 导出另一项目')
  const crossPath = taskPathOf(base, task.id, '/edit-script').replace(
    `/projects/${base.project.id}/`,
    `/projects/${otherProject.id}/`,
  )
  assertJmError(await jmSend(base.ctx, base.group, 'GET', crossPath), base.group, 403, 'PROJECT_FORBIDDEN')
}

async function assertMissingTask(base: Jm015Base): Promise<void> {
  assertJmError(await exportEditScript(base, 'jmt_missing_task'), base.group, 404, 'JM_TASK_NOT_FOUND')
}

export async function runExportScenario(base: Jm015Base): Promise<void> {
  const task = await setupExportTask(base)
  const exported = await assertExportConsistency(base, task)
  await assertPromptsConsistent(base, task, exported)
  await assertExportAccess(base, task)
  await assertMissingTask(base)
}
