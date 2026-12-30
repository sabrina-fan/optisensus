import { readBoundedStream } from './proxy-body.ts'
import { sha256HexOf } from './upload-stream.ts'
import { asRecord, readJsonRecord, type JsonRecord } from './identity-client.ts'
import { imageCreationProjectsPath, imageCreationProjectBase } from './image-creation-http.ts'
import { fetchModelCapabilities, modelSettingsBase } from './model-settings-client.ts'
import type { ModelCapability } from './model-settings-types.ts'
import { sessionAccountKey } from './workbench-session-identity.ts'

export type Scope = { accountKey: string; workspaceId: string; projectId: string }
export type Source = { assetId: string; versionId: string; enrollmentProfileKey: string }
export type Sample = Pick<Source, 'assetId' | 'versionId'> & { label: string }
export type Selection = { scope: Scope; source: Source }
export type Order = { synthesisProfileKey: string; text: string; rate: number; idempotencyKey: string }
export class AccessChanged extends Error {
  constructor() {
    super('账号、项目或素材授权已变化，请重新核验。')
  }
}

async function read(path: string, signal: AbortSignal, body?: unknown) {
  const response = await fetch(path, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    ...(body !== undefined && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  if ([401, 403].includes(response.status)) throw new AccessChanged()
  if (path.endsWith('/voice-clones/preview') && response.status !== 200) throw new Error('未签发试听授权')
  const data = await readJsonRecord(response)
  if (![200, 202].includes(response.status) || data?.status !== 'ok') throw new Error('未能核实回执')
  return data
}

async function verifyActor(scope: Scope, signal: AbortSignal) {
  const id = asRecord((await read('/api/workbench', signal)).user)?.id
  if (typeof id !== 'string' || sessionAccountKey(id) !== scope.accountKey) throw new AccessChanged()
}

async function verifyProject(scope: Scope, signal: AbortSignal) {
  const data = await read(imageCreationProjectsPath(scope.workspaceId), signal)
  const projects = Array.isArray(data.projects) ? data.projects.map(asRecord) : []
  if (
    asRecord(data.workspace)?.id !== scope.workspaceId ||
    data.workbench !== 'ic' ||
    data.canWrite !== true ||
    !projects.some((p) => p?.id === scope.projectId && p.canWrite === true)
  )
    throw new AccessChanged()
}

function wav(version: JsonRecord | undefined) {
  return (
    version &&
    typeof version.contentType === 'string' &&
    version.contentType.split(';')[0]?.trim().toLowerCase() === 'audio/wav' &&
    (version.retentionClass === undefined || version.retentionClass === 'original') &&
    (version.status === undefined || version.status === 'ready')
  )
}

// 素材列表给出当前版，跨项目引用的许可只覆盖详情中绑定的版本。
async function pinnedVersion(path: string, id: string, projectId: string, signal: AbortSignal) {
  const detail = await read(path + '/' + encodeURIComponent(id), signal).catch(() => null)
  const asset = asRecord(detail?.asset)
  if (asset?.id !== id || asset.status !== 'active' || !Array.isArray(asset.versions)) return
  const ref = asRecord(asset.reference)
  if (ref?.state !== 'active' || ref.projectId !== projectId || ref.assetId !== id) return
  return asset.versions.map(asRecord).find((v) => v?.versionId === ref.versionId)
}

function audioAsset(item: unknown, assetId?: string) {
  const a = asRecord(item)
  if (assetId !== undefined && a?.id !== assetId) return null
  return a?.status === 'active' && a.canWrite === true && a.category === 'audio' && validId(a.id)
    ? { id: a.id, record: a }
    : null
}
async function samplesOf(scope: Scope, signal: AbortSignal, assetId?: string) {
  const path = imageCreationProjectBase(scope.workspaceId, scope.projectId) + '/assets'
  const { assets } = await read(path, signal)
  if (!Array.isArray(assets)) throw new AccessChanged()
  const samples: Sample[] = []
  for (const item of assets) {
    const asset = audioAsset(item, assetId)
    if (!asset) continue
    const { id, record } = asset
    const owned = record.projectId === scope.projectId
    const v = owned ? asRecord(record.currentVersion) : await pinnedVersion(path, id, scope.projectId, signal)
    if (v && wav(v) && validId(v.versionId))
      samples.push({
        assetId: id,
        versionId: v.versionId,
        label: String(record.name) + ' · v' + String(v.versionNumber) + (owned ? '' : ' · 项目引用'),
      })
  }
  return samples
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/u.test(value)
}
function authorized(p: ModelCapability) {
  const grant = p.authorization
  return (
    p.provider === 'bailian' &&
    p.modelId === 'cosyvoice-v3.5-plus' &&
    p.unavailableReason === null &&
    p.available &&
    grant.authorized &&
    grant.state === 'active' &&
    (grant.expiresAt === null || Date.parse(grant.expiresAt) > Date.now())
  )
}
function cloneProfile(p: ModelCapability) {
  return (
    p.purpose === 'speech.synthesize' &&
    p.capabilities.length === 2 &&
    p.parameters.voice?.type === 'string' &&
    !p.parameters.voice.enum &&
    p.parameters.rate?.type === 'number' &&
    p.capabilities.includes('speech.clone') &&
    p.capabilities.includes('audio.synthesize')
  )
}
export async function loadChoices(scope: Scope, signal: AbortSignal, assetId?: string) {
  await verifyProject(scope, signal)
  const samples = await samplesOf(scope, signal, assetId)
  const available = await fetchModelCapabilities(modelSettingsBase(scope.workspaceId, 'ic'))
  const profiles = available.filter(
    (p) =>
      authorized(p) &&
      available.filter((other) => other.profileKey === p.profileKey && other.purpose === p.purpose).length ===
        1,
  )
  await verifyActor(scope, signal)
  return {
    samples,
    enrollment: profiles.filter(
      (p) =>
        p.purpose === 'speech.enroll' && p.capabilities.length === 1 && p.capabilities[0] === 'speech.enroll',
    ),
    synthesis: profiles.filter(cloneProfile),
  }
}
export type Choices = Awaited<ReturnType<typeof loadChoices>>

async function checkBinding({ scope, source }: Selection, signal: AbortSignal, order?: Order) {
  const choices = await loadChoices(scope, signal, source.assetId).catch(() => {
    throw new AccessChanged()
  })
  if (
    !choices.samples.some((s) => s.assetId === source.assetId && s.versionId === source.versionId) ||
    !choices.enrollment.some((p) => p.profileKey === source.enrollmentProfileKey) ||
    (order && !choices.synthesis.some((p) => p.profileKey === order.synthesisProfileKey))
  )
    throw new AccessChanged()
}

const states = ['absent', 'created', 'deploying', 'ready', 'unavailable', 'pending', 'failed'] as const
export type Voice = { state: (typeof states)[number]; revision: number }
type Command =
  | { op: 'lookup' }
  | { op: 'create'; consent: true }
  | { op: 'refresh'; expectedRevision: number }
function endpoint(scope: Scope, op: string) {
  return imageCreationProjectBase(scope.workspaceId, scope.projectId) + '/speech/voice-clones/' + op
}

export async function voiceRequest(
  selection: Selection,
  command: Command,
  signal: AbortSignal,
): Promise<Voice> {
  const { scope, source } = selection
  const { op, ...extra } = command
  if (op !== 'lookup') await checkBinding(selection, signal)
  else await verifyActor(scope, signal)
  const data = await read(endpoint(scope, op), signal, { ...source, ...extra })
  await verifyActor(scope, signal)
  const voice = asRecord(data.voice)
  const state = states.find((s) => s === voice?.state)
  const revision = voice?.revision
  if (!state || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0)
    throw new Error('状态回执异常')
  if (command.op === 'refresh' && revision < command.expectedRevision) throw new Error('状态回执过期')
  return { state, revision }
}

function resultVersion(value: unknown) {
  const audio = asRecord(value)
  if (
    !audio ||
    !validId(audio.versionId) ||
    (audio.contentType !== 'audio/wav' && audio.contentType !== 'audio/mpeg') ||
    typeof audio.byteSize !== 'number' ||
    audio.byteSize <= 0
  )
    throw new Error('音频版本异常')
  const { versionId, byteSize, contentType, sha256 } = audio
  const digest = typeof sha256 === 'string' && /^[a-f0-9]{64}$/u.test(sha256) ? sha256 : null
  return { versionId, byteSize, contentType, digest }
}
function matchingOrder(s: JsonRecord, order: Order) {
  return (
    typeof s.voice === 'string' &&
    s.voice.startsWith('clone:') &&
    s.profileKey === order.synthesisProfileKey &&
    s.purpose === 'speech.synthesize' &&
    s.text === order.text &&
    s.rate === order.rate
  )
}
function receipt(data: JsonRecord, order: Order, previousId?: string) {
  const s = asRecord(data.synthesis)
  if (
    !s ||
    !validId(s.synthesisId) ||
    (previousId && previousId !== s.synthesisId) ||
    !matchingOrder(s, order)
  )
    throw new Error('合成回执不匹配')
  const status = s.status
  if (status !== 'synthesizing' && status !== 'failed' && status !== 'succeeded')
    throw new Error('合成状态异常')
  return {
    id: s.synthesisId,
    status,
    voice: s.voice,
    invocation: s.modelInvocationId,
    audio: status === 'succeeded' ? resultVersion(s.audio) : null,
  }
}
export async function synthesisRequest(
  selection: Selection,
  op: 'recover' | 'synthesize',
  order: Order,
  signal: AbortSignal,
  { beforeSend, previousId }: { beforeSend: () => void; previousId: string | undefined },
) {
  await checkBinding(selection, signal, order)
  signal.throwIfAborted()
  beforeSend()
  const data = await read(endpoint(selection.scope, op), signal, { ...selection.source, ...order })
  await verifyActor(selection.scope, signal)
  return receipt(data, order, previousId)
}

type Result = ReturnType<typeof receipt>
type Output = NonNullable<Result['audio']>
function checkedOutput(expected: Result, actual: Result) {
  const a = expected.audio
  const b = actual.audio
  if (
    !a?.digest ||
    !b ||
    a.versionId !== b.versionId ||
    a.digest !== b.digest ||
    a.byteSize !== b.byteSize ||
    a.contentType !== b.contentType ||
    expected.voice !== actual.voice ||
    expected.invocation !== actual.invocation
  )
    throw new Error('试听结果与原单不符')
  return a
}

function checkedGrant(value: unknown, versionId: string) {
  const g = asRecord(value)
  if (
    g?.method !== 'GET' ||
    g.purpose !== 'preview' ||
    g.versionId !== versionId ||
    typeof g.url !== 'string' ||
    typeof g.expiresAt !== 'string'
  )
    throw new Error('试听授权不匹配')
  const expires = Date.parse(g.expiresAt)
  if (!(expires > Date.now())) throw new Error('试听授权已失效')
  return { url: mediaUrl(g.url), expires }
}
function mediaUrl(raw: string) {
  if (!URL.canParse(raw) || /[\s\\#]/u.test(raw)) throw new Error('试听地址无效')
  const url = new URL(raw)
  const local = ['127.0.0.1', 'localhost', '[::1]']
  const loopback =
    url.protocol === 'http:' && local.includes(url.hostname) && local.includes(location.hostname)
  if (url.username || url.password || (!loopback && url.protocol !== 'https:'))
    throw new Error('试听地址无效')
  return url
}

async function verifyHeaders(response: Response, { byteSize, contentType }: Output) {
  const mime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  const length = response.headers.get('content-length')
  if (response.status !== 200 || mime !== contentType || (length !== null && Number(length) !== byteSize)) {
    await response.body?.cancel()
    throw new Error('音频响应不符')
  }
}
async function download(url: URL, audio: Output, signal: AbortSignal) {
  const { byteSize, contentType, digest } = audio
  if (!Number.isSafeInteger(byteSize) || byteSize > 64 * 1024 * 1024) throw new Error('音频超出试听大小限制')
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal,
  })
  await verifyHeaders(response, audio)
  const result = await readBoundedStream(response.body, byteSize)
  if (!result.ok || result.bytes.length !== byteSize || sha256HexOf(result.bytes) !== digest)
    throw new Error('音频校验失败')
  return new Blob([new Uint8Array(result.bytes)], { type: contentType })
}

export async function previewAudio(
  selection: Selection,
  order: Order,
  expected: Result,
  signal: AbortSignal,
) {
  await checkBinding(selection, signal, order)
  const { scope, source } = selection
  const data = await read(endpoint(scope, 'preview'), signal, { ...source, ...order })
  const audio = checkedOutput(expected, receipt(data, order, expected.id))
  const { url, expires } = checkedGrant(data.grant, audio.versionId)
  await verifyActor(scope, signal)
  const remaining = expires - Date.now()
  if (remaining <= 0) throw new Error('试听授权已失效')
  const blob = await download(
    url,
    audio,
    AbortSignal.any([signal, AbortSignal.timeout(Math.min(30000, remaining))]),
  )
  await checkBinding(selection, signal, order)
  signal.throwIfAborted()
  if (Date.now() >= expires) throw new Error('试听授权已失效')
  return { blob, expires }
}
