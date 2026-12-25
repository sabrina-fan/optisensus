import assert from 'node:assert/strict'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  assertJmError,
  assertJmSafe,
  createTask,
  jmModelsPath,
  jmSend,
  jmTaskPath,
  modelsOf,
  tasksOf,
} from './jm-http-flow.mts'
import {
  seedBaseProfiles,
  seedStatusProfiles,
  setBudget,
  taskCreateBody,
  updateBody,
  verifyModelQueries,
  type NarrationBase,
} from './jm-http-narration-fixtures.mts'
import {
  createDraftTask,
  editTaskAndConflicts,
  reselectModel,
  verifyLibraryAvailability,
  verifyListAndReopen,
  verifyMaterialAndGenerate,
  verifyModelStateRefusals,
  verifyOtherDrafts,
} from './jm-http-narration-task-flows.mts'

async function verifyViewer(base: NarrationBase): Promise<void> {
  const { ctx, group, project } = base
  const viewer = await createActiveAccount(ctx, 'jm-narration-viewer@example.test', '口播只读成员')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const sendAsViewer = async (method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => {
    const response = await ctx.client.request(path, {
      method,
      cookie: viewer.cookie,
      ...(body === undefined ? {} : { body }),
    })
    assertJmSafe(response, group, [viewer.userId, viewer.email])
    return response
  }
  modelsOf(await sendAsViewer('GET', jmModelsPath(group)))
  tasksOf(await sendAsViewer('GET', jmTaskPath(group, project.id)))
  assertJmError(
    await sendAsViewer('POST', jmTaskPath(group, project.id), taskCreateBody()),
    group,
    403,
    'ROLE_FORBIDDEN',
  )
  assertJmError(
    await sendAsViewer('PUT', `${jmTaskPath(group, project.id)}/jmt_any`, updateBody()),
    group,
    403,
    'ROLE_FORBIDDEN',
  )
  assertJmError(
    await sendAsViewer('POST', `${jmTaskPath(group, project.id)}/jmt_any/generate`, { expectedVersion: 1 }),
    group,
    403,
    'ROLE_FORBIDDEN',
  )
}

async function verifyScopeIsolation(base: NarrationBase): Promise<void> {
  const { ctx, group } = base
  const anonymous = await ctx.client.request(jmModelsPath(group))
  assertJmSafe(anonymous, group)
  assert.equal(anonymous.status, 401)
  assert.deepEqual(Object.keys(anonymous.body as object).sort(), ['code', 'message'])
  assert.equal((anonymous.body as { code?: string }).code, 'SESSION_REQUIRED')
  const icGroup = await createSyntheticGroup(ctx, 'jm-narration-ic', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, '口播跨工作台项目')
  assertJmError(
    await jmSend(ctx, icGroup, 'GET', jmModelsPath(icGroup)),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
  assertJmError(
    await createTask(ctx, icGroup, icProject.id, taskCreateBody()),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
}

export async function runNarrationScenario(ctx: PermissionContext, simulator: Mp005Simulator): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'jm-narration', 'jm')
  const project = await createNamedProject(ctx, group, '口播任务项目')
  seedBaseProfiles(simulator, group.namespace)
  seedStatusProfiles(simulator, group.namespace)
  simulator.setCapabilityExtra({
    secret: 'SYNTHETIC_JM_CAPABILITY_SECRET',
    token: 'SYNTHETIC_JM_TOKEN_MARKER',
    nested: { apiKey: 'SYNTHETIC_JM_KEY_MARKER' },
  })
  await setBudget(ctx, group, 'synthetic-video-v1', 'provider_fee_micros', 5_000_000)
  await setBudget(ctx, group, 'synthetic-video-v1', 'compute_ms', 120_000)
  const base: NarrationBase = { ctx, group, project, simulator }
  const models = await verifyModelQueries(base)
  const draft = await createDraftTask(base)
  const edited = await editTaskAndConflicts(base, draft)
  const reselected = await reselectModel(base, edited)
  await verifyListAndReopen(base, reselected)
  const applied = await verifyMaterialAndGenerate(base, reselected)
  const revised = await verifyModelStateRefusals(base, applied.task)
  await verifyLibraryAvailability(base, revised, applied.library)
  await verifyOtherDrafts(base)
  await verifyViewer(base)
  await verifyScopeIsolation(base)
  assert.equal(models.models.length, 5)
  simulator.setCapabilityExtra(undefined)
}
