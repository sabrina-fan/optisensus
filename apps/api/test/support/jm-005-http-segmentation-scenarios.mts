import assert from 'node:assert/strict'
import { assertJmError, assertJmSafe, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import type { JmTaskView } from './jm-http-types.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  SCRIPT_LONG,
  SCRIPT_TARGET,
  createSegTask,
  getTaskOf,
  legacyLongBody,
  otherGroup,
  otherProject,
  planTask,
  segmentationBody,
  updateTaskOf,
} from './jm-005-http-flow.mts'
import { assertPlannedReadback, assertSegments, errorMessage } from './jm-005-http-scenario-asserts.mts'

export async function balancedSegmentationScenario(base: NarrationBase): Promise<void> {
  const created = taskOf(await createSegTask(base, segmentationBody()), 201)
  assert.equal(created.duration_source, 'text')
  assert.equal(created.expected_seconds, 42)
  assertSegments(created.segments, [29, 13])
  assert.equal(created.segments.map((row) => row.text).join(''), SCRIPT_LONG)
  assert.deepEqual(created.timing, {
    source: '按指定总时长，完整句子优先',
    total_seconds: 42,
    segments: 2,
    speech_rate: 4.76,
  })
  assert.equal(created.pace_profile, null)
  assert.equal(created.pace_analysis, null)
  const reopened = taskOf(await getTaskOf(base, created.id), 200)
  assert.equal(reopened.version, 1)
  assert.deepEqual(reopened.segments, created.segments)
  assert.deepEqual(reopened.timing, created.timing)
  assert.equal(reopened.duration_source, 'text')

  const draft = taskOf(await createSegTask(base, legacyLongBody({ speed: 2 })), 201)
  assert.equal(draft.timing, null)
  assert.deepEqual(draft.segments, [])
  assert.equal(draft.duration_source, 'auto')
  const planned = taskOf(await planTask(base, draft.id, { expectedVersion: 1 }), 200)
  assertPlannedReadback(planned, 2)
  const readback = taskOf(await getTaskOf(base, draft.id), 200)
  assertPlannedReadback(readback, 2)
  assert.deepEqual(readback.segments, planned.segments)
  assert.deepEqual(readback.timing, planned.timing)

  assertJmError(await planTask(base, draft.id, { expectedVersion: 1 }), base.group, 409, 'JM_TASK_CONFLICT')
  assertJmError(
    await planTask(base, draft.id, { expectedVersion: 2, ownerNamespace: 'ns_forged' }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  const empty = taskOf(await createSegTask(base, legacyLongBody({ script: '' })), 201)
  const emptyPlan = await planTask(base, empty.id, { expectedVersion: 1 })
  assertJmError(emptyPlan, base.group, 422, 'JM_PLAN_FAILED')
  assert.equal(errorMessage(emptyPlan), '请先输入或提取口播文案')
  const unchanged = taskOf(await getTaskOf(base, empty.id), 200)
  assert.equal(unchanged.version, 1)
  assert.deepEqual(unchanged.segments, [])
  const badExpected = await createSegTask(
    base,
    segmentationBody({ script: SCRIPT_TARGET, expected_seconds: 6001 }),
  )
  assertJmError(badExpected, base.group, 400, 'INVALID_JM_INPUT')
  assert.equal(errorMessage(badExpected), '预计总时长须大于0且不超过6000秒')
}

async function planningFailureGuards(base: NarrationBase, created: JmTaskView): Promise<void> {
  const longSentence = '一'.repeat(80)
  const failedPlan = await updateTaskOf(base, created.id, {
    name: created.name,
    script: longSentence,
    scene: created.scene,
    speed: 2,
    budget: created.budget,
    expectedVersion: 1,
    duration_source: 'auto',
    expected_seconds: null,
  })
  assertJmError(failedPlan, base.group, 422, 'JM_PLAN_FAILED')
  assert.ok(errorMessage(failedPlan).includes('超过30秒上限'))
  const preserved = taskOf(await getTaskOf(base, created.id), 200)
  assert.equal(preserved.version, 1)
  assert.equal(preserved.script, created.script)
  assert.deepEqual(preserved.segments, created.segments)
  const clearScript = await updateTaskOf(base, created.id, {
    name: created.name,
    script: '',
    scene: created.scene,
    speed: 2,
    budget: created.budget,
    expectedVersion: 1,
    duration_source: 'auto',
    expected_seconds: null,
  })
  assertJmError(clearScript, base.group, 422, 'JM_PLAN_FAILED')
  assert.equal(errorMessage(clearScript), '当前已有分段，不能通过清空整篇文案覆盖；原内容已保留')
  const mismatch = await updateTaskOf(base, created.id, {
    name: created.name,
    script: `${SCRIPT_LONG}新增一句。`,
    scene: created.scene,
    speed: 2,
    budget: created.budget,
    expectedVersion: 1,
    segments: [{ text: '另一段台词。', duration: 5 }],
  })
  assertJmError(mismatch, base.group, 422, 'JM_SEGMENTS_INVALID')
  assert.equal(
    errorMessage(mismatch),
    '整篇文案和分段台词同时修改且内容不同，请先将两处文案核对一致；本次未保存，所有编辑仍保留',
  )
  assert.equal(taskOf(await getTaskOf(base, created.id), 200).version, 1)
}

async function isolationGuards(base: NarrationBase, created: JmTaskView): Promise<void> {
  const other = await otherProject(base)
  assertJmError(
    await jmSend(
      base.ctx,
      base.group,
      'GET',
      `${jmTaskPath(base.group, other.id)}/${created.id}/pace-measurements`,
    ),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', `${jmTaskPath(base.group, other.id)}/${created.id}/plan`, {
      expectedVersion: 1,
    }),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  const anonymous = await base.ctx.client.request(
    `${jmTaskPath(base.group, base.project.id)}/${created.id}/pace-measurements`,
  )
  assertJmSafe(anonymous, base.group)
  assert.equal(anonymous.status, 401)
  assert.equal((anonymous.body as { code?: string }).code, 'SESSION_REQUIRED')
  const icGroup = await otherGroup(base.ctx)
  const icProject = await createNamedProject(base.ctx, icGroup, '跨工作台分段项目')
  assertJmError(
    await jmSend(base.ctx, icGroup, 'POST', `${jmTaskPath(icGroup, icProject.id)}/${created.id}/plan`, {
      expectedVersion: 1,
    }),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
}

async function verifyViewer(base: NarrationBase, task: JmTaskView): Promise<void> {
  const viewer = await createActiveAccount(
    base.ctx,
    `jm-005-viewer-${Date.now()}@example.test`,
    '分段只读成员',
  )
  const invitationId = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitationId)
  const sendAsViewer = async (method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => {
    const response = await base.ctx.client.request(path, {
      method,
      cookie: viewer.cookie,
      ...(body === undefined ? {} : { body }),
    })
    assertJmSafe(response, base.group, [viewer.email])
    return response
  }
  const path = `${jmTaskPath(base.group, base.project.id)}/${task.id}`
  assert.equal(taskOf(await sendAsViewer('GET', path), 200).id, task.id)
  assert.equal((await sendAsViewer('GET', `${path}/pace-measurements`)).status, 200)
  assertJmError(
    await sendAsViewer('POST', `${path}/plan`, { expectedVersion: task.version }),
    base.group,
    403,
    'ROLE_FORBIDDEN',
  )
  assertJmError(
    await sendAsViewer('PUT', `${path}/segments`, {
      expectedVersion: task.version,
      segments: [{ text: '第一句。', duration: 5 }],
    }),
    base.group,
    403,
    'ROLE_FORBIDDEN',
  )
  assertJmError(
    await sendAsViewer('POST', `${path}/calibrate`, { expectedVersion: task.version }),
    base.group,
    403,
    'ROLE_FORBIDDEN',
  )
}

export async function segmentationGuardsScenario(base: NarrationBase): Promise<void> {
  const created = taskOf(
    await createSegTask(
      base,
      segmentationBody({
        script: SCRIPT_LONG,
        speed: 2,
        duration_source: 'auto',
        expected_seconds: null,
      }),
    ),
    201,
  )
  await planningFailureGuards(base, created)
  await isolationGuards(base, created)
  await verifyViewer(base, created)
}
