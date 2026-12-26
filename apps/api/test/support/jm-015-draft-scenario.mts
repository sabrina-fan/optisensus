import assert from 'node:assert/strict'
import { assertJmError, jmSend } from './jm-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  createParkTask,
  draftViewOf,
  readDraft,
  readTask,
  saveDraft,
  taskPathOf,
  type Jm015Base,
} from './jm-015-flow.mts'

type DraftInput = {
  task?: string
  version?: number
  baseline?: string
  snapshot?: Record<string, unknown>
  checkpoint?: string
  edited_at?: number
  pending?: boolean
  round_key?: string
}

function draftBody(taskId: string, overrides: DraftInput): Record<string, unknown> {
  return {
    task: taskId,
    version: 1,
    baseline: 'baseline-one',
    snapshot: { script: '编辑中的公园稿' },
    checkpoint: 'one',
    edited_at: 5000,
    pending: true,
    ...overrides,
  }
}

async function assertDraftPersistence(base: Jm015Base, taskId: string): Promise<void> {
  assert.equal(draftViewOf(await readDraft(base, taskId)), null)
  const created = draftViewOf(await saveDraft(base, taskId, draftBody(taskId, {})))
  assert.ok(created)
  assert.equal(created.task, taskId)
  assert.equal(created.round_key, 'r1')
  assert.equal(created.version, 1)
  assert.equal(created.pending, true)
  assert.equal(created.edited_at, 5000)
  assert.equal(created.checkpoint, 'one')
  assert.equal(typeof created.saved_at, 'string')
  assert.deepEqual(created.snapshot, { script: '编辑中的公园稿' })

  const repeated = draftViewOf(
    await saveDraft(base, taskId, draftBody(taskId, { snapshot: { script: '不应覆盖' }, edited_at: 6000 })),
  )
  assert.equal(repeated?.id, created.id)
  assert.deepEqual(repeated?.snapshot, { script: '编辑中的公园稿' })

  const older = draftViewOf(
    await saveDraft(
      base,
      taskId,
      draftBody(taskId, { checkpoint: 'zero', edited_at: 1000, snapshot: { script: '旧稿' } }),
    ),
  )
  assert.deepEqual(older?.snapshot, { script: '编辑中的公园稿' })
  assert.equal(older?.checkpoint, 'one')

  // 草稿可以保存编辑器的任意 JSON，字段同名也不能按任务或账本记录改写。
  const snapshot = {
    script: '新稿',
    segments: [{ text: '第一段', duration: 6 }],
    metadata: {
      id: taskId,
      budget: 10,
      version: 1,
      spent: 3,
      budgetRequests: [{ editor: '保留编辑器原始字段' }],
    },
  }
  const newer = draftViewOf(
    await saveDraft(
      base,
      taskId,
      draftBody(taskId, {
        checkpoint: 'two',
        edited_at: 9000,
        baseline: 'baseline-two',
        snapshot,
      }),
    ),
  )
  assert.equal(newer?.checkpoint, 'two')
  assert.equal(newer?.edited_at, 9000)
  assert.deepEqual(newer?.snapshot, snapshot)
  assert.deepEqual(draftViewOf(await readDraft(base, taskId))?.snapshot, snapshot)
}

async function assertDraftValidation(base: Jm015Base, taskId: string): Promise<void> {
  const mismatch = await saveDraft(base, taskId, draftBody(taskId, { task: 'jmt_other' }))
  assertJmError(mismatch, base.group, 400, 'JM_DRAFT_TASK_MISMATCH')
  assert.ok(mismatch.text.includes('草稿任务不匹配'))
  assertJmError(
    await saveDraft(base, taskId, draftBody(taskId, { version: 2 })),
    base.group,
    400,
    'JM_DRAFT_INVALID',
  )
  assertJmError(
    await saveDraft(base, taskId, draftBody(taskId, { snapshot: [] as never })),
    base.group,
    400,
    'JM_DRAFT_INVALID',
  )
  assertJmError(
    await saveDraft(
      base,
      taskId,
      draftBody(taskId, { checkpoint: 'big', edited_at: 9500, snapshot: { blob: 'x'.repeat(1_050_000) } }),
    ),
    base.group,
    413,
    'JM_DRAFT_TOO_LARGE',
  )
  assertJmError(
    await saveDraft(base, taskId, draftBody(taskId, { round_key: 'r9', checkpoint: 'stale-round' })),
    base.group,
    400,
    'JM_DRAFT_INVALID',
  )
}

async function assertDraftAccessIsolation(base: Jm015Base, taskId: string): Promise<void> {
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM-015 草稿另一项目')
  assertJmError(
    await jmSend(
      base.ctx,
      base.group,
      'GET',
      `${taskPathOf(base, taskId)}/draft`.replace(
        `/projects/${base.project.id}/`,
        `/projects/${otherProject.id}/`,
      ),
    ),
    base.group,
    403,
    'PROJECT_FORBIDDEN',
  )
  const viewer = await createActiveAccount(
    base.ctx,
    `jm-015-viewer-${Date.now()}@example.test`,
    '草稿只读成员',
  )
  const invitation = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitation)
  const viewerGet = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${taskId}/draft`,
    { method: 'GET', cookie: viewer.cookie },
  )
  assert.equal(viewerGet.status, 200, `只读成员应可读取草稿: ${viewerGet.text}`)
  const viewerWrite = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${taskId}/draft`,
    {
      method: 'POST',
      cookie: viewer.cookie,
      body: draftBody(taskId, { checkpoint: 'viewer', edited_at: 10000 }),
    },
  )
  assert.equal(viewerWrite.status, 403, `只读成员写入草稿应被拒绝: ${viewerWrite.text}`)
}

async function assertDraftByteBoundary(base: Jm015Base, taskId: string): Promise<void> {
  const max = 1024 * 1024
  const blob = 'x'.repeat(max - Buffer.byteLength(JSON.stringify({ blob: '' })))
  const persisted = draftViewOf(
    await saveDraft(
      base,
      taskId,
      draftBody(taskId, {
        edited_at: 15000,
        checkpoint: 'limit',
        snapshot: { blob },
      }),
    ),
  )
  assert.equal(persisted?.checkpoint, 'limit')
  for (const extra of [1, 65536]) {
    assertJmError(
      await saveDraft(
        base,
        taskId,
        draftBody(taskId, {
          edited_at: 16000,
          checkpoint: 'oversize',
          snapshot: { blob: blob + 'x'.repeat(extra) },
        }),
      ),
      base.group,
      413,
      'JM_DRAFT_TOO_LARGE',
    )
  }
  assert.equal(draftViewOf(await readDraft(base, taskId))?.checkpoint, 'limit')
  const other = await jmSend(base.ctx, base.group, 'POST', taskPathOf(base, taskId, '/restart'), {
    blob: blob + 'x',
  })
  assert.equal(other.status, 413)
}

export async function runDraftScenario(base: Jm015Base): Promise<void> {
  const task = await createParkTask(base)
  await assertDraftPersistence(base, task.id)
  const unchanged = await readTask(base, task.id)
  assert.equal(unchanged.version, task.version)
  assert.equal(unchanged.name, task.name)
  assert.equal(unchanged.script, task.script)
  assert.equal(unchanged.spent, 0)
  await assertDraftValidation(base, task.id)
  await assertDraftAccessIsolation(base, task.id)
  await assertDraftByteBoundary(base, task.id)
}
