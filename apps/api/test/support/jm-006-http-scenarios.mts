import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { assertJmError, createTask, getTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  assertNoPromptLeak,
  completeFirstUpload,
  getPrompts,
  PROMPT_SCRIPT,
  savePrompts,
  type PromptTestBase,
} from './jm-006-http-fixtures.mts'

export type PromptEnvelope = {
  status: 'ok'
  task: { id: string; version: number; shooting_mode: string; wardrobe: string }
  segments: {
    index: number
    duration: number
    prompt: string
    auto_prompt: string
    prompt_override: string | null
    is_custom: boolean
    utf16_length: number
    remaining_utf16: number
    uses_first_segment_tail_frame: boolean
    editable: boolean
  }[]
  shooting_mode: string
  wardrobe: string
  effective_wardrobe: string
  limits: {
    local: { min_duration_sec: number; max_duration_sec: number; prompt_max_utf16: number }
    simulator: { min_duration_sec: number; max_duration_sec: number; prompt_max_utf16: number | null }
    selected_model: { profile_key: string; prompt_max_length: number | null } | null
    live_api: { status: string }
    differences: string[]
  }
  tail_frame: {
    cache_ready: boolean
    source: { width: number; height: number; sha256: string } | null
    cache: { width: number; height: number; image_sha256: string; content_type: string } | null
    invalidation_reason: string | null
    history: { event: string }[]
  }
  prompt_history: { version: number; segmentIndex: number; reason: string }[]
}

export function promptsOf(response: ApiResponse, status = 200): PromptEnvelope {
  assert.equal(response.status, status, `提示词响应异常: ${response.text}`)
  assertNoPromptLeak(response)
  const body = response.body as PromptEnvelope
  assert.equal(body.status, 'ok')
  return body
}

export async function createTwoSegmentTask(base: PromptTestBase, overrides: Record<string, unknown> = {}) {
  const response = await createTask(base.ctx, base.group, base.project.id, {
    name: '连续口播提示词任务',
    kind: 'narration',
    script: PROMPT_SCRIPT,
    scene: '安静的米色客厅',
    speed: 4,
    budget: 300,
    duration_source: 'text',
    expected_seconds: 38,
    shooting_mode: 'tripod',
    wardrobe: '米白色西装外套',
    modelProfileKey: 'video-primary',
    modelParameters: { prompt: '合成主模型提示' },
    ...overrides,
  })
  return taskOf(response, 201)
}

function assertInitialPromptLimits(initial: PromptEnvelope): void {
  assert.equal(initial.segments.length, 2)
  assert.equal(initial.shooting_mode, 'tripod')
  assert.equal(initial.effective_wardrobe, '米白色西装外套')
  assert.equal(initial.segments[0]?.uses_first_segment_tail_frame, false)
  assert.equal(initial.segments[1]?.uses_first_segment_tail_frame, true)
  assert.match(initial.segments[0]!.auto_prompt, /固定机位中近景/u)
  assert.match(initial.segments[0]!.auto_prompt, /米白色西装外套/u)
  assert.match(initial.segments[1]!.auto_prompt, /始终引用第一段尾帧/u)
  assert.equal(initial.limits.local.min_duration_sec, 5)
  assert.equal(initial.limits.local.max_duration_sec, 30)
  assert.equal(initial.limits.local.prompt_max_utf16, 14_500)
  assert.equal(initial.limits.simulator.min_duration_sec, 1)
  assert.equal(initial.limits.simulator.prompt_max_utf16, null)
  assert.equal(initial.limits.selected_model?.profile_key, 'video-primary')
  assert.equal(initial.limits.selected_model?.prompt_max_length, 40)
  assert.equal(initial.limits.live_api.status, 'unverified')
}

async function assertPromptSaveBoundaries(
  base: PromptTestBase,
  taskId: string,
  emojiExact: string,
): Promise<PromptEnvelope> {
  // Boundary: exact 14,500 UTF-16 units with emoji surrogate pairs succeeds.
  const savedExact = promptsOf(
    await savePrompts(base, taskId, {
      expectedVersion: 1,
      shooting_mode: 'selfie',
      wardrobe: '浅灰针织衫',
      edits: [{ index: 1, text: emojiExact }],
    }),
  )
  assert.equal(savedExact.task.version, 2)
  assert.equal(savedExact.segments[0]?.utf16_length, 14_500)
  assert.equal(savedExact.segments[0]?.is_custom, true)
  assert.match(savedExact.segments[0]!.auto_prompt, /浅灰针织衫/u)
  assert.match(savedExact.segments[1]!.auto_prompt, /延续第一段尾帧已有的持机高度/u)
  assert.match(savedExact.segments[1]!.auto_prompt, /保持服装款式、颜色、纽扣、配饰与左右位置/u)
  assert.equal(savedExact.prompt_history.length, 1)
  assert.ok(!('actorUserId' in savedExact.prompt_history[0]!))

  // Boundary: 14,501 UTF-16 units rejected atomically; all old values & version preserved.
  const overRes = await savePrompts(base, taskId, {
    expectedVersion: 2,
    edits: [
      { index: 2, text: '应当被回滚的第二段修改' },
      { index: 1, text: `${emojiExact}x` },
    ],
  })
  assertJmError(overRes, base.group, 422, 'JM_PROMPT_TOO_LONG')
  const preserved = promptsOf(await getPrompts(base, taskId))
  assert.equal(preserved.task.version, 2)
  assert.equal(preserved.segments[0]?.prompt, emojiExact)
  assert.equal(preserved.segments[1]?.is_custom, false)

  // Idempotent save does not bump version.
  const idem = promptsOf(
    await savePrompts(base, taskId, {
      expectedVersion: 2,
      edits: [{ index: 1, text: `  ${emojiExact}\r\n` }],
    }),
  )
  assert.equal(idem.task.version, 2)

  // Reset segment 1 to auto prompt and confirm history & stale version guard.
  const reset = promptsOf(
    await savePrompts(base, taskId, {
      expectedVersion: 2,
      edits: [{ index: 1, text: '' }],
    }),
  )
  assert.equal(reset.task.version, 3)
  assert.equal(reset.segments[0]?.is_custom, false)
  assert.match(reset.segments[0]!.prompt, /手持自拍口播/u)
  assert.equal(reset.prompt_history[0]?.reason, 'reset')
  assertJmError(
    await savePrompts(base, taskId, { expectedVersion: 2, edits: [{ index: 1, text: '过期写入' }] }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
  return preserved
}

async function assertDurationBoundaries(
  base: PromptTestBase,
  taskId: string,
  preserved: PromptEnvelope,
): Promise<void> {
  // 5–30 s integer duration boundaries preserve old values on out-of-range edits.
  const segPath = `${jmTaskPath(base.group, base.project.id)}/${taskId}/segments`
  for (const badDuration of [4, 31, 5.5]) {
    const res = await jmSend(base.ctx, base.group, 'PUT', segPath, {
      expectedVersion: 3,
      segments: [{ ...preserved.segments[0], duration: badDuration }, preserved.segments[1]],
    })
    assertJmError(res, base.group, 422, 'JM_SEGMENTS_INVALID')
  }
  const afterBadDur = taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200)
  assert.equal(afterBadDur.version, 3)
}

export async function promptEditingAndLimitsScenario(base: PromptTestBase): Promise<void> {
  const task = await createTwoSegmentTask(base)
  const initial = promptsOf(await getPrompts(base, task.id))
  assertInitialPromptLimits(initial)
  const emojiExact = '😀'.repeat(7250)
  const preserved = await assertPromptSaveBoundaries(base, task.id, emojiExact)
  await assertDurationBoundaries(base, task.id, preserved)
}

async function assertPromptAccessBoundaries(
  base: PromptTestBase,
  taskId: string,
  taskPath: string,
): Promise<void> {
  // Anonymous rejected with 401.
  const anon = await base.ctx.client.request(`${taskPath}/prompts`, { method: 'GET' })
  assert.equal(anon.status, 401)

  // Forged ownerNamespace rejected with 400.
  assertJmError(
    await savePrompts(base, taskId, {
      expectedVersion: 1,
      ownerNamespace: 'ns_forged',
      edits: [{ index: 1, text: '越权' }],
    }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )

  // Cross-project 404.
  const secondProject = await createNamedProject(base.ctx, base.group, 'JM-006 另一项目')
  const crossProj = await jmSend(
    base.ctx,
    base.group,
    'GET',
    `${jmTaskPath(base.group, secondProject.id)}/${taskId}/prompts`,
  )
  assertJmError(crossProj, base.group, 404, 'JM_TASK_NOT_FOUND')

  // Cross-workbench 403.
  const icGroup = await createSyntheticGroup(base.ctx, 'jm-006-ic', 'ic')
  const crossWb = await base.ctx.client.request(`${taskPath}/prompts`, {
    method: 'GET',
    cookie: icGroup.account.cookie,
  })
  assertJmError(crossWb, base.group, 403, 'WORKBENCH_FORBIDDEN')
}

async function assertViewerReadOnly(base: PromptTestBase, taskId: string, taskPath: string): Promise<void> {
  // Viewer can read prompts, cannot write prompts or upload/extract tail frame.
  const viewer = await createActiveAccount(base.ctx, 'jm-006-viewer@example.test', 'viewer')
  const invitationId = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitationId)
  const viewerRead = await base.ctx.client.request(`${taskPath}/prompts`, {
    method: 'GET',
    cookie: viewer.cookie,
  })
  assert.equal(viewerRead.status, 200)
  for (const [path, body] of [
    [`${taskPath}/prompts`, { expectedVersion: 1, edits: [{ index: 1, text: '只读写入' }] }],
    [`${taskPath}/first-segment/uploads`, { fileName: 'v.mp4', contentType: 'video/mp4', byteSize: 16 }],
    [`${taskPath}/tail-frame`, { expectedVersion: 1 }],
  ] as const) {
    const res = await base.ctx.client.request(path, {
      method: path.endsWith('/prompts') ? 'PUT' : 'POST',
      cookie: viewer.cookie,
      body,
    })
    assert.equal(res.status, 403, `只读角色写入应被拒绝: ${path} ${res.text}`)
  }
}

async function assertMissingUploadRejected(base: PromptTestBase, taskId: string): Promise<void> {
  // Missing uploadId in completeFirstUpload fails cleanly.
  const badComplete = await completeFirstUpload(base, taskId, {
    expectedVersion: 1,
    uploadId: 'nonexistent-upload',
    sha256: 'a'.repeat(64),
  })
  assert.ok(badComplete.status >= 400)
}

export async function promptSecurityAndIsolationScenario(base: PromptTestBase): Promise<void> {
  const task = await createTwoSegmentTask(base)
  const taskPath = `${jmTaskPath(base.group, base.project.id)}/${task.id}`
  await assertPromptAccessBoundaries(base, task.id, taskPath)
  await assertViewerReadOnly(base, task.id, taskPath)
  await assertMissingUploadRejected(base, task.id)
}
