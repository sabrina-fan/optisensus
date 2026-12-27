import { videoWork, videoInput } from './depth-media-contract.js'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import { accessFail, AccessError } from './access-policy.js'
import { depthGateway } from './depth-client.js'
import { invocationFailure, depthJobErrorOf } from './depth-failures.js'
import {
  cancelInvocations,
  invocationRecordOf,
  plansOf,
  replaceInvocation,
  segmentInvocationInput,
  traceOf,
} from './depth-gateway.js'
import type { DepthAccess, DepthDeps } from './depth-service-types.js'
import { failPendingJob, settleDepthJob } from './depth-settlement.js'
import type {
  DepthInvocationRecord,
  DepthJobError,
  DepthJobRecord,
  DepthPendingPatch,
} from './depth-store-types.js'
import type { ModelInvocationView } from './mp-005-views.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelGatewayApi } from './platform-gateway.service.js'
import type { DepthSegmentPlan } from './depth/types.js'

const TRANSIENT_STATUS = 500
const TIMEOUT_ERROR = {
  code: 'DEPTH_JOB_TIMEOUT',
  message: '深度任务超时，未回写画布',
  reason: 'deadline_exceeded',
  status: 504,
} as const

type LoopState = {
  readonly deps: DepthDeps
  readonly access: DepthAccess
  readonly client: ModelGatewayApi
  readonly caller: ModelGatewayCaller
  readonly trace: string
  readonly job: DepthJobRecord
  readonly plans: readonly DepthSegmentPlan[]
  readonly now: Date
  recovery?: boolean
  invocations: DepthInvocationRecord[]
  outputs: unknown[]
}

function failureFromView(view: ModelInvocationView) {
  const fallback =
    view.status === 'cancelled'
      ? 'MODEL_INVOCATION_CANCELLED'
      : view.status === 'interrupted' || view.status === 'unknown'
        ? 'MODEL_INVOCATION_INCOMPLETE'
        : 'MODEL_INVOCATION_FAILED'
  const code = view.error?.code ?? fallback
  return invocationFailure(code, `model_invocation_${view.status}`)
}

function matchesOrder(view: ModelInvocationView, job: DepthJobRecord, id?: string) {
  return (
    view.provider === 'volcengine-mediakit' &&
    view.profileKey === job.profileKey &&
    view.purpose === job.purpose &&
    (id === undefined || view.invocationId === id)
  )
}

function checkVideoReceipt(state: LoopState, view: ModelInvocationView, id?: string) {
  const work = videoWork(state.job)
  if (!work) return
  if (
    !matchesOrder(view, state.job, id) ||
    view.modelId !== work.expectedModel.modelId ||
    view.configVersion !== work.expectedModel.configVersion ||
    view.inputDigest !== sha256Hex(canonicalJson({ mediaTool: videoInput(work) })) ||
    Object.keys(view.parameters).length !== 0
  ) {
    accessFail('DEPTH_OUTPUT_INVALID', '模型回执与锁定配置或任务不一致', 422, 'depth_model_mismatch')
  }
}

function failedStatus(view: ModelInvocationView): boolean {
  return (
    view.status === 'failed' ||
    view.status === 'cancelled' ||
    view.status === 'interrupted' ||
    view.status === 'unknown'
  )
}

async function savePending(state: LoopState, patch: DepthPendingPatch): Promise<DepthJobRecord> {
  const store = await state.deps.depthDb.store()
  const saved = await store.updatePendingJob(state.access.scope, state.job.id, patch, state.now)
  if (saved !== null) return saved
  return (await store.findJob(state.access.scope, state.job.id)) ?? state.job
}

function failLoop(
  state: LoopState,
  invocations: readonly DepthInvocationRecord[],
  error: DepthJobError,
): Promise<DepthJobRecord> {
  return failPendingJob({
    deps: state.deps,
    scope: state.access.scope,
    job: state.job,
    invocations,
    error,
    now: state.now,
  })
}

async function failFromView(state: LoopState, view: ModelInvocationView): Promise<DepthJobRecord> {
  const cancelled = await cancelInvocations(state.client, state.caller, state.invocations, state.trace)
  state.invocations = cancelled
  return failLoop(state, state.invocations, failureFromView(view))
}

async function failFromError(state: LoopState, error: AccessError, reason: string): Promise<DepthJobRecord> {
  state.invocations = await cancelInvocations(state.client, state.caller, state.invocations, state.trace)
  return failLoop(state, state.invocations, depthJobErrorOf(error, reason))
}

// 首次提交可能仍在传输，暂时查无原单不能覆盖其他请求已经找回的回执。
function retryableLookup(error: AccessError, lookup = true) {
  return (
    error.status >= TRANSIENT_STATUS ||
    (lookup && error.status === 404 && error.code === 'MODEL_INVOCATION_NOT_FOUND')
  )
}
async function latestJob(state: LoopState) {
  const store = await state.deps.depthDb.store()
  return (await store.findJob(state.access.scope, state.job.id)) ?? state.job
}

type SubmitResult =
  | { readonly kind: 'record'; readonly record: DepthJobRecord }
  | { readonly kind: 'submitted'; readonly view: ModelInvocationView }

async function submitMissing(state: LoopState, index: number): Promise<SubmitResult> {
  const plan = state.plans[index] as DepthSegmentPlan
  const entry = state.invocations[index] as DepthInvocationRecord
  const recover = Boolean(videoWork(state.job) && state.recovery)
  try {
    const view = recover
      ? await state.client.lookupInvocation(state.caller, state.job.idempotencyKey, state.trace)
      : (
          await state.client.submitInvocation(
            state.caller,
            segmentInvocationInput(state.job, plan, state.plans.length),
            state.trace,
          )
        ).invocation
    checkVideoReceipt(state, view)
    const { errorCode: _code, errorMessage: _message, ...original } = entry
    const next = invocationRecordOf(recover ? original : entry, view)
    state.invocations = replaceInvocation(state.invocations, index, next)
    if (failedStatus(view)) {
      return { kind: 'record', record: await failFromView(state, view) }
    }
    if (view.status === 'succeeded') state.outputs[index] = view.output
    return { kind: 'submitted', view }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    if (videoWork(state.job) && retryableLookup(error, recover)) {
      return { kind: 'record', record: await latestJob(state) }
    }
    return submitError(state, index, error)
  }
}

async function submitError(state: LoopState, index: number, accessError: AccessError): Promise<SubmitResult> {
  const entry = state.invocations[index] as DepthInvocationRecord
  const next: DepthInvocationRecord = {
    ...entry,
    status: Object.hasOwn(state.job.parameters, 'videoDepth') ? 'unknown' : 'not_submitted',
    errorCode: accessError.code,
    errorMessage: accessError.message,
  }
  state.invocations = replaceInvocation(state.invocations, index, next)
  if (accessError.status < TRANSIENT_STATUS) {
    return { kind: 'record', record: await failFromError(state, accessError, 'model_submit_failed') }
  }
  const saved = await savePending(state, { invocations: state.invocations })
  return { kind: 'record', record: saved }
}

async function ensureSubmissions(state: LoopState): Promise<DepthJobRecord | null> {
  for (let index = 0; index < state.plans.length; index += 1) {
    const entry = state.invocations[index]
    if (entry === undefined) continue
    if (entry.invocationId !== undefined) continue
    const outcome = await submitMissing(state, index)
    if (outcome.kind === 'record') return outcome.record
    if (state.job.submittedAt === null) {
      const saved = await savePending(state, {
        invocations: state.invocations,
        submittedAt: state.now,
      })
      if (saved.status !== 'pending') return saved
    } else {
      const saved = await savePending(state, { invocations: state.invocations })
      if (saved.status !== 'pending') return saved
    }
  }
  return null
}

type LookupResult =
  | { readonly kind: 'pending' }
  | { readonly kind: 'succeeded'; readonly output: unknown }
  | { readonly kind: 'terminal'; readonly record: DepthJobRecord }

async function lookupOne(state: LoopState, index: number): Promise<LookupResult> {
  const entry = state.invocations[index] as DepthInvocationRecord
  const invocationId = entry.invocationId as string
  try {
    const view = await state.client.getInvocation(state.caller, invocationId, state.trace)
    checkVideoReceipt(state, view, invocationId)
    state.invocations = replaceInvocation(state.invocations, index, invocationRecordOf(entry, view))
    if (failedStatus(view)) {
      return { kind: 'terminal', record: await failFromView(state, view) }
    }
    if (view.status === 'succeeded') return { kind: 'succeeded', output: view.output }
    return { kind: 'pending' }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    if (videoWork(state.job) && retryableLookup(error))
      return { kind: 'terminal', record: await latestJob(state) }
    const accessError = error
    if (accessError.status < TRANSIENT_STATUS) {
      return {
        kind: 'terminal',
        record: await failFromError(state, accessError, 'model_invocation_lookup_failed'),
      }
    }
    return { kind: 'terminal', record: await savePending(state, { invocations: state.invocations }) }
  }
}

type CollectResult = { readonly kind: 'record'; readonly record: DepthJobRecord } | { readonly kind: 'ready' }

async function collectOutputs(state: LoopState): Promise<CollectResult> {
  let pending = false
  for (let index = 0; index < state.plans.length; index += 1) {
    if (state.outputs[index] !== undefined && state.invocations[index]?.status === 'succeeded') continue
    const result = await lookupOne(state, index)
    if (result.kind === 'terminal') return { kind: 'record', record: result.record }
    if (result.kind === 'pending') {
      pending = true
      continue
    }
    state.outputs[index] = result.output
  }
  if (pending) {
    const saved = await savePending(state, { invocations: state.invocations })
    return { kind: 'record', record: saved }
  }
  return { kind: 'ready' }
}

async function timeoutJob(
  deps: DepthDeps,
  access: DepthAccess,
  job: DepthJobRecord,
  now: Date,
): Promise<DepthJobRecord> {
  const client = depthGateway(deps.gateway, access)
  const invocations = await cancelInvocations(client, access.caller, job.invocations, traceOf())
  const store = await deps.depthDb.store()
  const updated = await store.updatePendingJob(
    access.scope,
    job.id,
    {
      status: 'timed_out',
      error: TIMEOUT_ERROR,
      result: null,
      writeback: null,
      completedAt: now,
      invocations,
    },
    now,
  )
  return updated ?? (await store.findJob(access.scope, job.id)) ?? job
}

function stateInvalidError(): DepthJobError {
  return {
    code: 'DEPTH_JOB_STATE_INVALID',
    message: '深度任务状态异常，未回写画布',
    reason: 'state_invalid',
    status: 409,
  }
}

function stateOf(deps: DepthDeps, access: DepthAccess, job: DepthJobRecord, now: Date): LoopState {
  const plans = plansOf(job)
  return {
    deps,
    access,
    client: depthGateway(deps.gateway, access),
    caller: access.caller,
    trace: traceOf(),
    job,
    plans,
    now,
    invocations: [...job.invocations],
    outputs: Array.from({ length: plans.length }),
  }
}

async function processPending(
  deps: DepthDeps,
  access: DepthAccess,
  job: DepthJobRecord,
  now: Date,
): Promise<DepthJobRecord> {
  const state = stateOf(deps, access, job, now)
  state.recovery = true
  if (state.invocations.length !== state.plans.length) {
    return failLoop(state, state.invocations, stateInvalidError())
  }
  const blocked = await ensureSubmissions(state)
  if (blocked !== null) return blocked
  const collected = await collectOutputs(state)
  if (collected.kind === 'record') return collected.record
  return settleDepthJob(deps, {
    scope: access.scope,
    job,
    invocations: state.invocations,
    outputs: state.outputs,
    now,
  })
}

function allSucceeded(state: LoopState): boolean {
  if (state.invocations.length === 0) return false
  return state.invocations.every((entry) => entry.status === 'succeeded')
}

export async function submitDepthJob(
  deps: DepthDeps,
  access: DepthAccess,
  job: DepthJobRecord,
  now: Date,
): Promise<DepthJobRecord> {
  if (videoWork(job) && now.getTime() >= Date.parse(job.deadlineAt)) return timeoutJob(deps, access, job, now)
  const state = stateOf(deps, access, job, now)
  if (state.invocations.length !== state.plans.length) {
    return failLoop(state, state.invocations, stateInvalidError())
  }
  const blocked = await ensureSubmissions(state)
  if (blocked !== null) return blocked
  const store = await deps.depthDb.store()
  const latest = (await store.findJob(access.scope, job.id)) ?? job
  if (latest.status !== 'pending') return latest
  if (allSucceeded(state)) {
    return settleDepthJob(deps, {
      scope: access.scope,
      job: latest,
      invocations: state.invocations,
      outputs: state.outputs,
      now,
    })
  }
  return latest
}

export async function reconcileDepthJob(
  deps: DepthDeps,
  access: DepthAccess,
  jobId: string,
): Promise<DepthJobRecord> {
  const store = await deps.depthDb.store()
  const job = await store.findJob(access.scope, jobId)
  if (!job) {
    accessFail('DEPTH_JOB_NOT_FOUND', '深度任务不存在或无权访问', 404, 'depth_job_not_found')
  }
  if (job.status !== 'pending') return job
  const now = new Date()
  if (now.getTime() >= Date.parse(job.deadlineAt)) {
    return timeoutJob(deps, access, job, now)
  }
  return processPending(deps, access, job, now)
}
