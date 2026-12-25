import type { JsonRecord } from '../integration/safety.mts'
import {
  businessReady,
  createFrameJob,
  createPricingRule,
  frameJobAction,
  login,
  scopeOf,
  setBudget,
  taskEvents,
  uploadAsset,
  usageSummary,
  type BusinessScope,
} from './business.mts'
import { startTopologyServices, stopTopologyServices } from './context.mts'
import { sourceFrameBody } from './frame-helpers.mts'
import type { SyntheticClip } from './media-fixtures.mts'
import { errorCodeOf, platformBaseUrlOf, platformRequest, providerEvents } from './provider.mts'
import type { ProviderCaller } from './provider.mts'
import { addTimeline, check, sleep, type CreatedJob, type DrillState, type FixtureScope } from './state.mts'
import {
  eventTypesOf,
  jobOfResponse,
  recordOf,
  stringOf,
  usageSnapshotOf,
  type UsageSnapshot,
} from './values.mts'

export function callerOfScope(scope: FixtureScope): ProviderCaller {
  return { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
}

export function scopeForProject(state: DrillState, projectId: string): BusinessScope {
  return scopeOf(state.session, {
    workspaceId: state.scope.workspaceId,
    workbench: state.scope.workbench,
    projectId,
  })
}

export async function loginBusiness(state: DrillState): Promise<void> {
  const baseUrl = `http://127.0.0.1:${state.env.servicePorts.businessApi}`
  const session = await login(
    baseUrl,
    state.scope.email,
    state.env.secrets.identityPasswords[state.scope.identityKey],
  )
  state.session = session
  state.biz = scopeOf(session, {
    workspaceId: state.scope.workspaceId,
    workbench: state.scope.workbench,
    projectId: state.scope.projectId,
  })
  addTimeline(state, 'session', 'business_login', {
    userId: state.scope.userId,
    workbench: state.scope.workbench,
  })
}

export async function configureUsage(state: DrillState): Promise<JsonRecord> {
  const budgets: JsonRecord[] = []
  for (const unit of ['provider_fee_micros', 'compute_ms']) {
    const result = await setBudget(state.biz, {
      userId: state.scope.userId,
      model: 'frame-model-v1',
      unit,
      limitAmount: 200_000,
    })
    budgets.push({ unit, status: result.status ?? 'ok' })
  }
  const rule = await createPricingRule(state.biz, {
    taskKind: 'clip_frame',
    model: 'frame-model-v1',
    operation: 'media.frame',
    terms: [
      { unit: 'provider_fee_micros', estimateAmount: 300, multiplierNumerator: 1, multiplierDenominator: 1 },
      { unit: 'compute_ms', estimateAmount: 1000, multiplierNumerator: 1, multiplierDenominator: 1 },
    ],
  })
  addTimeline(state, 'usage', 'pricing_configured', {
    budgets: budgets.length,
    rule: rule.rule !== undefined,
  })
  return { budgets, rule }
}

export async function uploadSyntheticVideo(
  state: DrillState,
  clip: SyntheticClip,
  name: string,
  assetId?: string,
) {
  return uploadAsset({
    scope: state.biz,
    bytes: clip.bytes,
    sha256: clip.sha256,
    fileName: clip.fileName,
    contentType: 'video/mp4',
    name,
    category: 'video',
    purpose: 'source',
    tlsCa: state.env.tls.cert,
    ...(assetId === undefined ? {} : { assetId }),
  })
}

function jobOverridesBody(overrides: {
  readonly authorizationExpiresAt?: string
  readonly source?: JsonRecord
  readonly attachments?: readonly JsonRecord[]
  readonly mapping?: import('./state.mts').MappingView
}): JsonRecord {
  return {
    ...(overrides.authorizationExpiresAt === undefined
      ? {}
      : { authorizationExpiresAt: overrides.authorizationExpiresAt }),
    ...(overrides.source === undefined ? {} : { source: overrides.source }),
    ...(overrides.attachments === undefined ? {} : { attachments: overrides.attachments }),
    ...(overrides.mapping === undefined ? {} : { mapping: overrides.mapping }),
  }
}

export async function createReadyFrameJob(
  state: DrillState,
  intentKey: string,
  overrides: {
    readonly authorizationExpiresAt?: string
    readonly source?: JsonRecord
    readonly attachments?: readonly JsonRecord[]
    readonly mapping?: import('./state.mts').MappingView
  } = {},
): Promise<CreatedJob> {
  const body = await sourceFrameBody({
    state,
    intentKey,
    uploaded: state.source.v2,
    width: Number(state.display.displayWidth),
    height: Number(state.display.displayHeight),
    ...jobOverridesBody(overrides),
  })
  const response = await createFrameJob(state.biz, body)
  const job = jobOfResponse(response, `创建取帧任务 ${intentKey}`, [201])
  const jobId = String(job.jobId)
  check(state, `取帧任务 ${intentKey} 创建为 ready`, job.status === 'ready', `status=${String(job.status)}`)
  return { jobId, intentKey, job }
}

export async function reconcileJob(
  state: DrillState,
  jobId: string,
  expected: readonly number[] = [200],
): Promise<JsonRecord> {
  const response = await frameJobAction(state.biz, jobId, 'reconcile')
  return jobOfResponse(response, `对账取帧任务 ${jobId}`, expected)
}

export async function usageForTask(state: DrillState, taskId: string): Promise<JsonRecord> {
  return usageSummary(state.biz, `?taskId=${encodeURIComponent(taskId)}`)
}

export async function taskUsageSnapshot(state: DrillState, taskId: string): Promise<UsageSnapshot> {
  return usageSnapshotOf(await usageForTask(state, taskId))
}

export async function tokenProbeVersion(
  state: DrillState,
  token: string,
  versionId: string,
): Promise<{ status: number; code: string | null }> {
  const response = await platformRequest(`${platformBaseUrlOf(state.env)}/v1/storage/assets/${versionId}`, {
    token,
  })
  const code = errorCodeOf(response) ?? stringOf(recordOf(response.json)?.code) ?? null
  return { status: response.status, code }
}

export async function waitForBusinessReady(
  state: DrillState,
  timeoutMs = 15_000,
): Promise<{ status: number; json: unknown }> {
  const deadline = Date.now() + timeoutMs
  let last: { status: number; json: unknown } = { status: 0, json: null }
  for (;;) {
    last = await businessReady(state.session.baseUrl)
    if (last.status === 200) return last
    if (Date.now() >= deadline) return last
    await sleep(250)
  }
}

export async function restartAllServices(
  state: DrillState,
  phase: string,
  label: string,
  detail: JsonRecord = {},
): Promise<void> {
  const stopped = await stopTopologyServices(state.env)
  addTimeline(state, phase, `${label}_stopped`, {
    services: stopped.map((entry) => ({ name: entry.name, pid: entry.pid, stopped: entry.stopped })),
    ...detail,
  })
  const running = await startTopologyServices(state.env)
  addTimeline(state, phase, `${label}_started`, { pids: running.pids, ...detail })
  await loginBusiness(state)
  const ready = await waitForBusinessReady(state, 15_000)
  check(
    state,
    `${label} 后业务服务就绪`,
    ready.status === 200,
    `status=${ready.status} body=${JSON.stringify(ready.json).slice(0, 200)}`,
  )
}

export async function auditTask(
  state: DrillState,
  taskId: string,
  executionId?: string,
): Promise<JsonRecord> {
  const events = await taskEvents(state.biz, taskId)
  const businessTypes = [...new Set(eventTypesOf(events))]
  let platformTypes: string[] = []
  if (executionId !== undefined) {
    platformTypes = [
      ...new Set(
        eventTypesOf(
          await providerEvents({
            env: state.env,
            caller: state.caller,
            executionId,
          }),
        ),
      ),
    ]
  }
  return {
    businessTypes,
    platformTypes,
    businessEventCount: events.length,
  }
}
