import type { ModelGatewayApi } from '../platform-gateway-types.ts'
import type { ModelInvocationInput } from '../mp-005-contract.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import type { DubSettings, PopostHttpScope } from './types.ts'
import { digestOf } from './canonical.ts'
import { PopostError } from './errors.ts'

export type Interval = { startMs: number; endMs: number }
export type DubRequest = {
  model: ModelGatewayApi
  trace: string
  scope: Pick<PopostHttpScope, 'userId' | 'projectId' | 'workspaceId' | 'workbench' | 'ownerNamespace'>
  sample: { assetVersionId: string; digest: string; mediaType: string }
  trackVersion: string
  durationMs: number
  hasAudio: boolean
  automatic: boolean
  volume: number
  settings: DubSettings
  deadline?: number
  signal?: AbortSignal
}
type Artifact = { platformVersionId: string; digest: string; mediaType: 'audio/wav'; byteSize: number }
// Both IC renderers cap a job at 115 s. Separation and VAD share one budget.
const RENDER_BUDGET_MS = 115_000
type Waiting = DubRequest & { signal: AbortSignal }
type Flight = { controller: AbortController; waiters: number; result: Promise<ModelInvocationView> }
const active = new Map<string, Flight>()
const provider = 'volcengine-mediakit'
function fail(message = '音轨分析回执无效'): never {
  throw new PopostError('POPOST_MEDIA_INVALID', message)
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function integer(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n)
}

function positive(n: unknown): n is number {
  return integer(n) && n > 0
}

function verifyReceipt(view: ModelInvocationView, request: ModelInvocationInput, id: string) {
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    id.length > 128 ||
    view.invocationId !== id ||
    view.cancelRequested !== false ||
    view.error != null ||
    view.inputDigest !== digestOf(request.input) ||
    !record(view.parameters) ||
    Object.keys(view.parameters).length !== 0
  )
    fail()
  verifyModel(view, request)
}

function verifyModel(view: ModelInvocationView, request: ModelInvocationInput) {
  if (
    view.provider !== provider ||
    view.profileKey !== request.profileKey ||
    view.purpose !== request.purpose ||
    !request.expectedModel ||
    view.configVersion !== request.expectedModel.configVersion ||
    view.modelId !== request.expectedModel.modelId ||
    ('idempotencyKey' in view && view.idempotencyKey !== request.idempotencyKey)
  )
    fail()
}

function missingInvocation(error: unknown) {
  return (
    error instanceof Error &&
    'code' in error &&
    error.code === 'MODEL_INVOCATION_NOT_FOUND' &&
    (!('status' in error) || error.status === 404)
  )
}

async function recoverOrSend(r: Waiting, request: ModelInvocationInput) {
  const { model, trace, scope } = r
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  let receipt
  try {
    receipt = await model.lookupInvocation(caller, request.idempotencyKey, trace)
  } catch (error) {
    if (!missingInvocation(error)) throw error
    r.signal.throwIfAborted()
    receipt = (await model.submitInvocation(caller, request, trace)).invocation
  }
  const id = receipt.invocationId
  let delay = 100
  for (let polls = 0; ; polls++) {
    r.signal.throwIfAborted()
    verifyReceipt(receipt, request, id)
    if (receipt.status === 'succeeded') return receipt
    if (receipt.status !== 'pending' && receipt.status !== 'running')
      fail('音轨分析未成功或仍待确认，请按原请求查单')
    if (polls >= 64) throw timeoutError()
    await pause(delay, r.signal)
    r.signal.throwIfAborted()
    delay = Math.min(delay * 2, 2000)
    receipt = await model.getInvocation(caller, id, trace)
  }
}

async function pause(delay: number, signal: AbortSignal) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, delay)
  })
  try {
    await waitFor(elapsed, signal)
  } finally {
    clearTimeout(timer)
  }
}

function timeoutError() {
  return new PopostError('POPOST_TIMEOUT', '音轨分析超时，请按原请求查单')
}

// Stop waiting even when an in-flight gateway operation does not accept an AbortSignal.
async function waitFor<T>(task: Promise<T>, signal: AbortSignal, detach?: () => void): Promise<T> {
  let abort: () => void
  const stopped = new Promise<never>((_, reject) => {
    abort = () => {
      detach?.()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
  })
  try {
    return await Promise.race([task, stopped])
  } finally {
    signal.removeEventListener('abort', abort!)
    if (!signal.aborted) detach?.()
  }
}

async function joinOrder(r: Waiting, request: ModelInvocationInput) {
  const key = request.idempotencyKey
  let flight = active.get(key)
  if (!flight) {
    const controller = new AbortController()
    const result = recoverOrSend({ ...r, signal: controller.signal }, request)
    flight = { controller, waiters: 0, result }
    active.set(key, flight)
  }
  flight.waiters++
  const detach = () => {
    // Detach only this renderer. Never cancel a potentially billable platform order.
    if (--flight.waiters === 0) {
      active.delete(key)
      flight.controller.abort()
    }
  }
  return waitFor(flight.result, r.signal, detach)
}

function verifyExpiry(expiry: string | null) {
  if (expiry !== null && !(Date.parse(expiry) > Date.now())) fail('音频工具授权过期')
}

async function authorize(r: Waiting, separate: boolean) {
  r.signal.throwIfAborted()
  const { scope, settings, trace } = r
  const purpose = separate ? 'audio.separation' : 'speech.vad'
  const profileKey = separate ? settings.separationProfile : settings.vadProfile
  if (!profileKey) fail(separate ? '请选择人声分离配置' : '请选择人声检测配置')
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  const profiles = await waitFor(r.model.listCapabilities(caller, { purpose }, trace), r.signal)
  r.signal.throwIfAborted()
  const profile = profiles.find(
    (p) => p.profileKey === profileKey && p.provider === provider && p.purpose === purpose,
  )
  if (!profile?.available || !profile.authorization.authorized || profile.authorization.state !== 'active')
    fail('音频工具未授权')
  verifyExpiry(profile.authorization.expiresAt)
  return { profile, purpose, profileKey }
}

async function invoke(r: Waiting, separate: boolean) {
  const { scope, settings, sample } = r
  const { profile, purpose, profileKey } = await authorize(r, separate)
  const expectedModel = { modelId: profile.modelId, configVersion: profile.configVersion }
  const kind = separate ? 'separate-voice' : 'detect-voice-activity'
  const mediaTool = separate ? { kind, sample, scene: settings.scene, outputFormat: 'wav' } : { kind, sample }
  const body = { purpose, profileKey, expectedModel, input: { mediaTool }, parameters: {} }
  const idempotencyKey =
    'dub-' +
    digestOf({ scope, body, provider, authorization: profile.authorization, trackVersion: r.trackVersion })
  r.signal.throwIfAborted()
  const view = await joinOrder(r, { ...body, idempotencyKey })
  r.signal.throwIfAborted()
  const o = view.output
  if (
    !record(o) ||
    Object.keys(o).length !== 5 ||
    o.kind !== kind ||
    digestOf(o.sample) !== digestOf(sample) ||
    !positive(o.durationMs) ||
    Math.abs(o.durationMs - r.durationMs) > 40
  )
    fail()
  return {
    o,
    durationMs: o.durationMs,
    source: {
      provider,
      profileKey,
      ...expectedModel,
      trackVersion: r.trackVersion,
      invocationId: view.invocationId,
    },
  }
}

function intervalOf(item: unknown, earliest: number, durationMs: number): Interval {
  if (!record(item) || Object.keys(item).length !== 2) fail()
  const { startMs, endMs } = item
  if (
    !integer(startMs) ||
    !positive(endMs) ||
    startMs < earliest ||
    endMs <= startMs ||
    endMs > durationMs ||
    startMs % 10 ||
    endMs % 10
  )
    fail()
  return { startMs, endMs }
}

async function detect(r: Waiting) {
  const { o, durationMs, source } = await invoke(r, false)
  if (o.precisionMs !== 10 || !Array.isArray(o.segments) || o.segments.length > 5000) fail()
  const segments: Interval[] = []
  const coverage: Interval[] = []
  for (const item of o.segments as unknown[]) {
    const { startMs, endMs } = intervalOf(item, segments.at(-1)?.startMs ?? 0, durationMs)
    segments.push({ startMs, endMs })
    const last = coverage.at(-1)
    if (last && last.endMs >= startMs) last.endMs = Math.max(last.endMs, endMs)
    else coverage.push({ startMs, endMs })
  }
  return {
    source,
    durationMs,
    precisionMs: 10,
    segments,
    coverage,
    unsupported: ['minSpeechMs', 'minSilenceMs', 'paddingMs'],
  }
}

function artifact(a: unknown): Artifact {
  if (
    !record(a) ||
    Object.keys(a).length !== 4 ||
    typeof a.platformVersionId !== 'string' ||
    !/^[\w.:-]{1,128}$/u.test(a.platformVersionId) ||
    typeof a.digest !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(a.digest) ||
    a.mediaType !== 'audio/wav' ||
    !positive(a.byteSize)
  )
    fail()
  return {
    platformVersionId: a.platformVersionId,
    digest: a.digest,
    mediaType: a.mediaType,
    byteSize: a.byteSize,
  }
}

function trackOf(track: unknown, roles: string[], tracks: Map<string, Artifact>) {
  if (
    !record(track) ||
    Object.keys(track).length !== 2 ||
    typeof track.role !== 'string' ||
    !roles.includes(track.role) ||
    tracks.has(track.role)
  )
    fail()
  return { role: track.role, artifact: artifact(track.artifact) }
}

async function separateTracks(r: Waiting) {
  const { o, source, durationMs } = await invoke(r, true)
  const roles = ['Audio', 'Music'].includes(r.settings.scene)
    ? ['voice', 'background']
    : ['voice', 'music', 'sfx']
  if (o.scene !== r.settings.scene || !Array.isArray(o.tracks) || o.tracks.length !== roles.length) fail()
  const tracks = new Map<string, Artifact>()
  const ids = new Set([r.sample.assetVersionId])
  const hashes = new Set([r.sample.digest])
  for (const item of o.tracks as unknown[]) {
    const track = trackOf(item, roles, tracks)
    const a = track.artifact
    if (ids.has(a.platformVersionId) || hashes.has(a.digest)) fail()
    ids.add(a.platformVersionId)
    hashes.add(a.digest)
    tracks.set(track.role, a)
  }
  return { source, durationMs, backgrounds: roles.slice(1).map((role) => tracks.get(role)!) }
}

export async function analyzeDub(request: DubRequest) {
  request.signal?.throwIfAborted()
  const now = Date.now()
  const remaining = Math.min(RENDER_BUDGET_MS, (request.deadline ?? now + RENDER_BUDGET_MS) - now)
  if (!Number.isFinite(remaining) || remaining <= 0) throw timeoutError()
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(timeoutError()), remaining)
  const signal = request.signal ? AbortSignal.any([request.signal, timeout.signal]) : timeout.signal
  try {
    const result = await runAnalysis({ ...request, signal })
    signal.throwIfAborted()
    return result
  } finally {
    clearTimeout(timer)
  }
}

function analysisFailure(r: Waiting, error: unknown, message: string): never {
  r.signal.throwIfAborted()
  if (error instanceof PopostError && error.code === 'POPOST_TIMEOUT') throw error
  fail(message)
}

function analysisSteps(r: Waiting) {
  const background = r.hasAudio && r.volume > 0
  const separate = background && r.settings.mode === 'separate'
  const detectVoice = r.hasAudio && ((r.automatic && r.settings.align) || (background && !separate))
  return { separate, detectVoice }
}

async function analysisStep<T>(r: Waiting, action: () => Promise<T>, message: string) {
  try {
    return await action()
  } catch (error) {
    analysisFailure(r, error, message)
  }
}

async function runAnalysis(r: Waiting) {
  const { separate, detectVoice } = analysisSteps(r)
  if (separate && detectVoice)
    await analysisStep(r, () => authorize(r, false), '人声检测未获授权或不可用，未提交分离')
  const tracks = separate
    ? await analysisStep(r, () => separateTracks(r), '人声分离失败或待确认，请查单或手动选择原版兼容混音')
    : undefined
  const vad = detectVoice
    ? await analysisStep(r, () => detect(r), '人声检测失败或待确认，请检查授权并按原请求查单')
    : undefined
  return {
    vad,
    backgrounds: tracks?.backgrounds ?? [],
    separation: tracks?.source,
    trackDurationMs: tracks?.durationMs,
  }
}
