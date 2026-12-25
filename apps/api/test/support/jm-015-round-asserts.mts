import assert from 'node:assert/strict'
import { adminSqlSelect } from '@optisensus/database'
import { assertJmError, jmSend } from './jm-http-flow.mts'
import { LINE } from './jm-013-segment-review-fixtures.mts'
import { readFinalState } from './jm-014-composition-fixtures.mts'
import { createNamedProject } from './projects-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import {
  draftViewOf,
  listRounds,
  readDraft,
  readTask,
  restartTask,
  roundsViewOf,
  saveDraft,
  taskPathOf,
  type Jm015Base,
} from './jm-015-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'
import {
  restartPayload,
  roundResponseOf,
  type HistorySetup,
  type RoundResponse,
} from './jm-015-round-support.mts'

export async function assertRestartErrors(base: Jm015Base, task: JmTaskView): Promise<void> {
  assertJmError(
    await restartTask(base, task.id, restartPayload(task, 'rk-missing-confirm', { confirmed: false })),
    base.group,
    400,
    'JM_RESTART_CONFIRM_REQUIRED',
  )
  assertJmError(
    await restartTask(base, task.id, restartPayload(task, 'rk-bad-mode', { mode: 'copy' })),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await restartTask(base, task.id, restartPayload(task, 'rk-bad-id', { id: 'jmt_other' })),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await restartTask(base, task.id, restartPayload(task, '')),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await restartTask(base, task.id, restartPayload(task, 'rk-stale', { expectedVersion: task.version - 1 })),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
}

export async function assertRestartAccess(base: Jm015Base, task: JmTaskView): Promise<void> {
  const otherProject = await createNamedProject(base.ctx, base.group, 'JM-015 重制另一项目')
  const path = taskPathOf(base, task.id, '/restart').replace(
    `/projects/${base.project.id}/`,
    `/projects/${otherProject.id}/`,
  )
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', path, restartPayload(task, 'rk-cross-project')),
    base.group,
    403,
    'PROJECT_FORBIDDEN',
  )
  const viewer = await createActiveAccount(
    base.ctx,
    `jm-015-round-viewer-${Date.now()}@example.test`,
    '重制只读',
  )
  const invitation = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitation)
  const viewerRestart = await base.ctx.client.request(
    `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${task.id}/restart`,
    { method: 'POST', cookie: viewer.cookie, body: restartPayload(task, 'rk-viewer') },
  )
  assert.equal(viewerRestart.status, 403, `只读成员重制应被拒绝: ${viewerRestart.text}`)
}

function assertRestartedSegments(restarted: JmTaskView): void {
  assert.equal(restarted.segments.length, 2)
  for (const [index, segment] of restarted.segments.entries()) {
    assert.equal(segment.text, LINE)
    assert.equal(segment.duration, index === 0 ? 6 : 5)
    assert.equal(segment.status, 'draft')
    assert.equal(segment.cost, 0)
    assert.equal(segment.file, null)
  }
  assert.equal(restarted.segments[1]?.prompt_override, '第二轮手改提示词')
}

function assertRestartedMedia(restarted: JmTaskView, before: JmTaskView): void {
  assert.equal(restarted.media.person?.sha256, before.media.person?.sha256)
  assert.equal(restarted.media.voice?.sha256, before.media.voice?.sha256)
  assert.equal(restarted.libraryId, before.libraryId)
}

function assertRestartedPrompts(prompts: Awaited<ReturnType<typeof editPromptProbe>>): void {
  assert.equal(prompts.prompt_history.length, 1)
  assert.equal(prompts.segments[1]?.is_custom, true)
  assert.equal(prompts.segments[1]?.prompt_override, '第二轮手改提示词')
  assert.equal(prompts.segments[0]?.prompt_override, null)
}

export async function assertNewRoundTask(setup: HistorySetup, restarted: JmTaskView): Promise<void> {
  const before = setup.task
  assert.equal(restarted.id, before.id)
  assert.equal(restarted.name, '新一轮历史任务')
  assert.equal(restarted.round_number, 2)
  assert.equal(restarted.round_key, 'rk-round-1')
  assert.equal(restarted.version, before.version + 1)
  assert.equal(restarted.budget, 600)
  assert.equal(restarted.spent, 0)
  assertRestartedSegments(restarted)
  assertRestartedMedia(restarted, before)
  assertRestartedPrompts(await editPromptProbe(setup.base, restarted.id))
}

export async function editPromptProbe(base: Jm015Base, taskId: string) {
  const response = await jmSend(base.ctx, base.group, 'GET', taskPathOf(base, taskId, '/prompts'))
  assert.equal(response.status, 200, response.text)
  return response.body as {
    segments: { prompt_override: string | null; is_custom: boolean; prompt: string }[]
    prompt_history: unknown[]
  }
}

export async function assertHistoryState(setup: HistorySetup, response: RoundResponse): Promise<void> {
  const composition = await readFinalState(setup.segmentBase)
  assert.equal(composition.currentCompositionId, null)
  assert.equal(composition.compositions.length, 1)
  assert.equal(composition.compositions[0]?.status, 'historical')
  assert.equal(composition.compositions[0]?.historicalReason, 'segment_changed')
  const rounds = roundsViewOf(await listRounds(setup.base, setup.task.id))
  assert.equal(rounds.task_id, setup.task.id)
  assert.equal(rounds.round_number, 2)
  assert.equal(rounds.round_key, 'rk-round-1')
  assert.equal(rounds.rounds.length, 1)
  const round = rounds.rounds[0]!
  assert.equal(response.rounds.length, 1)
  assert.equal(round.round_number, 1)
  assert.equal(round.round_key, 'r1')
  assert.equal(round.name, '历史轮次合成任务')
  assert.equal(round.budget, 600)
  assert.equal(round.spent, 120)
  assert.equal(round.authorized, true)
  assert.equal(round.output?.file_name, setup.compositionFileName)
  assert.equal(round.segments.length, 2)
  assert.deepEqual(
    round.downloads.map((item) => [item.kind, item.label]),
    [
      ['full_video', '下载完整视频'],
      ['record', '下载文案与生成记录'],
      ['segment', '第1段'],
      ['segment', '第2段'],
    ],
  )
}

export async function assertRoundIdempotency(setup: HistorySetup): Promise<void> {
  const current = await readTask(setup.base, setup.task.id)
  const replay = roundResponseOf(
    await restartTask(
      setup.base,
      current.id,
      restartPayload(current, 'rk-round-1', {
        expectedVersion: undefined,
      }),
    ),
  )
  assert.equal(replay.unchanged, true)
  assert.equal(replay.task.version, current.version)
  assert.equal(replay.task.round_number, 2)
  assert.equal(replay.rounds.length, 1)
  const rows = await adminSqlSelect<{ count: number }>(
    setup.base.adminUrl,
    'SELECT COUNT(*)::int AS count FROM "business"."jm_task_rounds" WHERE task_id = $1',
    [setup.task.id],
  )
  assert.equal(Number(rows[0]?.count), 1)
}

export async function assertDraftRoundIsolation(setup: HistorySetup): Promise<void> {
  assert.equal(draftViewOf(await readDraft(setup.base, setup.task.id)), null)
  assertJmError(
    await saveDraft(setup.base, setup.task.id, {
      task: setup.task.id,
      version: 1,
      round_key: 'r1',
      baseline: 'old-round',
      snapshot: { script: '旧轮草稿' },
      checkpoint: 'old-round-draft',
      edited_at: 3000,
    }),
    setup.base.group,
    400,
    'JM_DRAFT_INVALID',
  )
  const next = draftViewOf(
    await saveDraft(setup.base, setup.task.id, {
      task: setup.task.id,
      version: 1,
      baseline: 'new-round',
      snapshot: { script: '新一轮未保存草稿' },
      checkpoint: 'new-round-draft',
      edited_at: 4000,
    }),
  )
  assert.equal(next?.round_key, 'rk-round-1')
  const drafts = await adminSqlSelect<{ count: number }>(
    setup.base.adminUrl,
    'SELECT COUNT(*)::int AS count FROM "business"."jm_editor_drafts" WHERE task_id = $1',
    [setup.task.id],
  )
  assert.equal(Number(drafts[0]?.count), 2)
}

export async function assertDraftBeforeRestart(base: Jm015Base, taskId: string): Promise<void> {
  assert.equal((await readTask(base, taskId)).version >= 1, true)
}

export async function assertRoundAccess(setup: HistorySetup): Promise<void> {
  const current = await readTask(setup.base, setup.task.id)
  const otherProject = await createNamedProject(setup.base.ctx, setup.base.group, 'JM-015 轮次另一项目')
  const path = taskPathOf(setup.base, setup.task.id, '/rounds').replace(
    `/projects/${setup.base.project.id}/`,
    `/projects/${otherProject.id}/`,
  )
  assertJmError(
    await jmSend(setup.base.ctx, setup.base.group, 'GET', path),
    setup.base.group,
    403,
    'PROJECT_FORBIDDEN',
  )
  const viewer = await createActiveAccount(
    setup.base.ctx,
    `jm-015-history-viewer-${Date.now()}@example.test`,
    '轮次只读',
  )
  const invitation = await inviteMember(
    setup.base.ctx,
    setup.base.group.account.cookie,
    setup.base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(setup.base.ctx, viewer.cookie, invitation)
  const viewerRounds = await setup.base.ctx.client.request(
    `/v1/workbench/workspaces/${setup.base.group.workspaceId}/workbenches/${setup.base.group.workbench}/projects/${setup.base.project.id}/jm/tasks/${current.id}/rounds`,
    { method: 'GET', cookie: viewer.cookie },
  )
  assert.equal(viewerRounds.status, 200, `只读成员应可查看历史轮次: ${viewerRounds.text}`)
  assert.ok(!viewerRounds.text.includes(setup.base.group.namespace))
}
