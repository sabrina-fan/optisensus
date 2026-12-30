import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { harnessAdminSession } from './support/platform-admin-http.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { submitBody, invocationOf } from './support/mp-005-test-support.mts'
import {
  ASYNC_MODEL,
  FEE,
  COMPUTE,
  SPEECH_MODEL,
  submission,
  type SummaryView,
} from './support/budgeted-call-http-fixtures.mts'
import { speechBody, speechOf } from './support/mp-006-test-support.mts'
import { jpegBody } from './support/tasks-http-harness.mts'
import { projectsPath } from './support/permissions-http-flow.mts'

type Opening = { workbench: string; id: string; ownerNamespace: string }
const profileKey = 'roles-chat'
const purpose = 'text.generate'
const defaults = { profileKey, defaultParameters: { temperature: 0.3 } }
const request = (key: string) =>
  submitBody(key, { profileKey, parameters: { prompt: '合成提示词', temperature: 0.8 } })
const selection = '/models/selections/text.generate'
const orders = '/models/invocations'

function client(h: ModelHarness, cookie: string) {
  return async (path: string, status = 200, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    const response = await h.request(path, { cookie, method, ...(body === undefined ? {} : { body }) })
    assert.equal(response.status, status, method + ' ' + path + ' ' + response.status)
    return response
  }
}

async function setup(h: ModelHarness) {
  const adminSession = await harnessAdminSession(h)
  const admin = client(h, adminSession.cookie)
  const sc = await h.newScenario('ic')
  const { workspaceId, account } = sc.group
  const actor = client(h, account.cookie)
  const manager = await h.addMember(sc)
  const base = '/v1/workspaces/' + workspaceId
  const roles = base + '/roles'
  const ownerNamespaces: Record<string, string> = { ic: sc.group.namespace }
  for (const workbench of ['cy', 'jm'] as const) {
    const opened = (await admin(roles + '/opening', 200, { workbench, entitlementId: null })).body as {
      ownerNamespace: string
    }
    ownerNamespaces[workbench] = opened.ownerNamespace
  }
  const state = (await admin(roles)).body as {
    workbenches: { workbench: string; entitlementId: string }[]
  }
  const openings: Opening[] = state.workbenches.map((entry) => ({
    workbench: entry.workbench,
    id: entry.entitlementId,
    ownerNamespace: ownerNamespaces[entry.workbench]!,
  }))
  const assignAs = (cookie: string, e: Opening, userId: string, role: string | null) =>
    client(h, cookie)(roles + '/assign', 200, {
      userId,
      entitlementId: e.id,
      workbench: e.workbench,
      role,
    })
  for (const e of openings) {
    await assignAs(
      adminSession.cookie,
      e,
      account.userId,
      e.workbench === 'ic' ? 'admin' : e.workbench === 'cy' ? 'member' : 'viewer',
    )
    await assignAs(adminSession.cookie, e, manager.userId, 'admin')
  }
  const assign = (e: Opening, role: string | null) => assignAs(adminSession.cookie, e, account.userId, role)
  const db = await connectGeneratedClient('business', h.adminUrl)
  return {
    admin,
    actor,
    manage: client(h, manager.cookie),
    userId: account.userId,
    workspaceId,
    assign,
    openings,
    db,
    sim: h.simulator,
  }
}

type Env = Awaited<ReturnType<typeof setup>>
async function snapshot(db: ConnectedBusinessClient, workspaceId: string) {
  const args = { where: { workspaceId }, orderBy: { id: 'asc' } }
  return Promise.all(
    [
      db.project,
      db.asset,
      db.assetUploadIntent,
      db.template,
      db.businessTask,
      db.businessTaskIntent,
      db.businessTaskOutbox,
      db.businessTaskEvent,
      db.workbenchModelSelection,
      db.budgetAccount,
      db.pricingRule,
      db.budgetReservation,
      db.ledgerEntry,
    ].map((table) => table.findMany(args)),
  )
}

async function ready(env: Env, workbench: string) {
  const { workspaceId, openings, manage, actor, sim, userId } = env
  const e = openings.find((item) => item.workbench === workbench)
  assert.ok(e)
  const path = projectsPath(workspaceId, workbench)
  const root = path.slice(0, -'/projects'.length)
  const { project } = (await manage(path, 201, { name: '计量边界' })).body as { project: { id: string } }
  seedLProfile(sim, e.ownerNamespace, {
    profileKey,
    modelId: ASYNC_MODEL,
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1 },
      temperature: { type: 'number', min: 0, max: 2, default: 0.2 },
    },
  })
  const config = workbench === 'ic' ? actor : manage
  await config(root + selection, 200, defaults, 'PUT')
  const terms = [FEE, COMPUTE].map((unit) => ({
    unit,
    estimateAmount: 100,
    multiplierNumerator: 1,
    multiplierDenominator: 1,
  }))
  for (const { unit } of terms)
    await config(
      root + '/usage/budgets',
      200,
      { userId, model: ASYNC_MODEL, unit, limitAmount: 1000, entitlementId: e.id },
      'PUT',
    )
  await config(root + '/usage/pricing-rules', 201, {
    entitlementId: e.id,
    taskKind: 'model_invocation',
    operation: purpose,
    model: ASYNC_MODEL,
    terms,
  })
  const summary = async () => (await manage(root + '/usage/summary')).body as SummaryView
  const selections = async () => (await manage(root + '/models/selections')).body
  assert.partialDeepStrictEqual(await selections(), { selections: [defaults] })
  return { root, e, summary, selections, tasks: path + '/' + project.id + '/tasks' }
}

type Bench = Awaited<ReturnType<typeof ready>>

async function blocked(env: Env, bench: Bench, operation: () => Promise<void>) {
  const before = await snapshot(env.db, env.workspaceId)
  const start = env.sim.requests.length
  const ops = env.sim.operations.length
  await operation()
  assert.equal(env.sim.requests.length, start, bench.e.workbench + ' 越权请求触达中台')
  assert.equal(env.sim.operations.length, ops)
  assert.deepEqual(await snapshot(env.db, env.workspaceId), before)
}

async function denyWrites(env: Env, bench: Bench, id?: string) {
  const { actor } = env
  const { root, tasks } = bench
  await blocked(env, bench, async () => {
    await actor(root + selection, 403, { profileKey, defaultParameters: { temperature: 0.9 } }, 'PUT')
    await actor(root + selection + '/reset', 403, {})
    await actor(root + orders, 403, request('roles-denied'))
    await actor(root + orders + '/stream', 403, request('roles-stream'))
    await actor(tasks, 403, jpegBody('roles-paid-task'))
    if (id) await actor(root + orders + '/' + id + '/cancel', 403, {})
  })
}

async function execute(env: Env, bench: Bench) {
  const { actor, sim } = env
  const { root, summary, selections, e } = bench
  const initial = await selections()
  const index = sim.operations.length
  const pending = submission(await actor(root + orders, 202, request('roles-paid')))
  assert.equal(pending.status, 'pending')
  assert.ok(pending.usageId)
  const received = sim.invocation(e.ownerNamespace, pending.invocationId)
  assert.equal(received?.parameters.temperature, 0.8)
  assert.deepEqual(await selections(), initial)
  const reserved = await summary()
  assert.equal(reserved.totals.reservedAmount, 200)
  assert.equal(reserved.reservations.length, 2)
  assert.ok(reserved.reservations.every((r) => r.usageId === pending.usageId && r.status === 'reserved'))
  assert.equal(sim.operations.slice(index).filter((o) => o.kind === 'submit').length, 1)
  return pending.invocationId
}

async function downgrade(env: Env, cy: Bench, id: string) {
  const { actor, assign, sim, db, workspaceId } = env
  await assign(cy.e, 'viewer')
  await denyWrites(env, cy, id)
  const before = await snapshot(db, workspaceId)
  const index = sim.operations.length
  const original = cy.root + orders + '/' + id
  const queried = invocationOf(await actor(original), 200)
  assert.equal(queried.invocationId, id)
  assert.equal(queried.status, 'succeeded')
  assert.deepEqual(
    sim.operations.slice(index).map((op) => op.kind),
    ['lookup'],
  )
  assert.deepEqual(await snapshot(db, workspaceId), before, '只读查单不能改变任务或账本')
  await assign(cy.e, null)
  await denyWrites(env, cy, id)
  await blocked(env, cy, async () => {
    await actor(original, 403)
    await actor(cy.root + '/usage/summary', 403)
  })
  await assign(cy.e, 'member')
  await actor(original)
  assert.equal((await cy.summary()).totals.settledAmount, 17)
  assert.equal(sim.operations.slice(index).filter((op) => op.kind === 'submit').length, 0)
}

async function speechRead(env: Env, cy: Bench) {
  const { actor, assign, sim, db, workspaceId, userId, manage } = env
  seedLProfile(sim, cy.e.ownerNamespace, {
    purpose: 'speech.transcribe',
    profileKey: 'transcription-default',
    modelId: SPEECH_MODEL,
    parameters: {},
  })
  const terms = [
    { unit: FEE, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 },
    { unit: COMPUTE, estimateAmount: 50, multiplierNumerator: 1, multiplierDenominator: 1 },
  ]
  for (const { unit } of terms)
    await manage(
      cy.root + '/usage/budgets',
      200,
      { userId, model: SPEECH_MODEL, unit, limitAmount: 100000, entitlementId: cy.e.id },
      'PUT',
    )
  await manage(cy.root + '/usage/pricing-rules', 201, {
    entitlementId: cy.e.id,
    taskKind: 'speech',
    operation: 'speech.transcribe',
    model: SPEECH_MODEL,
    terms,
  })
  const path = `/v1/workbench/workspaces/${workspaceId}/workbenches/cy/speech/transcriptions`
  const created = speechOf(await actor(path, 202, speechBody('roles-speech'), 'POST'), 202)
  assert.equal(created.status, 'transcribing')
  assert.ok(created.usageId)
  await assign(cy.e, 'viewer')
  await blocked(env, cy, async () => {
    await actor(path, 403, speechBody('roles-speech-denied'), 'POST')
    await actor(path + '/' + created.transcriptionId + '/cancel', 403, {})
  })
  const before = await snapshot(db, workspaceId)
  const requests = sim.requests.length
  const queried = speechOf(await actor(path + '/' + created.transcriptionId), 200)
  assert.equal(queried.transcriptionId, created.transcriptionId)
  assert.equal(queried.status, 'succeeded')
  assert.equal(sim.requests.length, requests + 1, '只读查询只触达中台一次原单读取')
  assert.deepEqual(await snapshot(db, workspaceId), before, '只读语音查单不能改变任务或账本')
  await assign(cy.e, null)
  await blocked(env, cy, async () => {
    await actor(path + '/' + created.transcriptionId, 403)
  })
  await assign(cy.e, 'member')
  await actor(path + '/' + created.transcriptionId, 200)
  const settled = await cy.summary()
  assert.equal(settled.totals.reservedAmount, 0)
  assert.ok(settled.totals.settledAmount > 17)
}

export async function roleEffects(t: TestContext) {
  const h = await startModelHarness({ extraEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: undefined } })
  t.after(() => h.close())
  const env = await setup(h)
  t.after(() => env.db.$disconnect())
  const ic = await ready(env, 'ic')
  const cy = await ready(env, 'cy')
  // 先为可写成员开户，再验证降级后即使有预算也不能提交。
  const opening = env.openings.find((e) => e.workbench === 'jm')
  assert.ok(opening)
  await env.assign(opening, 'member')
  const jm = await ready(env, 'jm')
  await env.assign(opening, 'viewer')
  await denyWrites(env, jm)
  await blocked(env, cy, async () => {
    await env.actor(cy.root + selection, 403, defaults, 'PUT')
    await env.actor(cy.root + selection + '/reset', 403, {})
  })
  const icId = await execute(env, ic)
  await env.actor(ic.root + orders + '/' + icId)
  assert.equal((await ic.summary()).totals.settledAmount, 17)
  const cyId = await execute(env, cy)
  await downgrade(env, cy, cyId)
  assert.equal((await jm.summary()).reservations.length, 0)
  await speechRead(env, cy)
}

export async function verifyRoleAccess(
  h: ModelHarness,
  db: ConnectedBusinessClient,
  scope: { workspaceId: string; workbench: 'ic' | 'cy' | 'jm'; project: string },
  role: 'admin' | 'member' | 'viewer' | 'platform',
  cookie: string,
) {
  const { workspaceId, workbench, project } = scope
  const api = client(h, cookie)
  const projects = projectsPath(workspaceId, workbench)
  const root = projects.slice(0, -'/projects'.length)
  const kinds = { ic: 'workflow', cy: 'editing-style', jm: 'narration' }
  const upload = { fileName: '合成.png', contentType: 'image/png', byteSize: 24 }
  const template = { kind: kinds[workbench], name: '共享模板', snapshot: { workbench, revision: 1 } }
  const effects = async () => ({
    rows: await snapshot(db, workspaceId),
    media: h.platform!.requests.length,
    requests: h.simulator.requests.length,
    operations: h.simulator.operations.length,
  })
  const visible = role !== 'platform'
  const canWrite = role === 'admin' || role === 'member'
  if (visible)
    assert.partialDeepStrictEqual((await api('/v1/workbench/workbenches')).body, {
      workspaces: [
        { id: workspaceId, workbenches: [{ workbench, role, canWrite, canConfigure: role === 'admin' }] },
      ],
    })
  if (canWrite) {
    await api(projects, 201, { name: '合成创作' })
    await api(project + '/assets/uploads', 201, upload)
    await api(project + '/tasks', 201, jpegBody('access-' + workbench + '-' + role))
  }
  if (role === 'admin') await api(root + '/templates', 201, template)
  const before = await effects()
  for (const path of [project, project + '/assets', project + '/tasks', root + '/usage/summary']) {
    await api(path, visible ? 200 : 403)
  }
  if (!canWrite) {
    await api(projects, 403, { name: '拒绝创建' })
    await api(project + '/assets/uploads', 403, upload)
    await api(project + '/tasks', 403, jpegBody('reject-' + workbench + '-' + role))
  }
  if (role !== 'admin') await api(root + '/templates', 403, template)
  assert.deepEqual(await effects(), before, workbench + ' ' + role)
  if (visible) {
    await api('/api/auth/sign-out', 200, undefined, 'POST')
    await api(project, 401)
    await api(projects, 401, { name: '失效写入' })
    assert.deepEqual(await effects(), before)
  }
}
