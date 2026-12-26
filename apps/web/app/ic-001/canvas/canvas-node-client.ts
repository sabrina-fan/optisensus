import { sha256Hex } from '../../../lib/canvas-archive-wire.ts'
import { openCanvas } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { requestImageJson, imageCreationProjectBase } from '../../../lib/image-creation-http.ts'
import { parseImageGenerationEnvelope } from '../../../lib/image-creation-parse.ts'
import {
  fetchModelCapabilities,
  modelSettingsBase,
  submitModelInvocation,
  fetchModelInvocation,
} from '../../../lib/model-settings-client.ts'
import type { ModelCapability, ModelInvocation } from '../../../lib/model-settings-types.ts'
import { collectVideoGeneration, submitVideoGeneration } from '../../../lib/video-generation-client.ts'
import { field, planNode } from './canvas-node-plan.ts'
import { nodePurpose, nodeRequest } from './canvas-node-request.ts'

export type NodeRun = {
  workspaceId: string
  canvas: CanvasProject
  nodeId: string
  draft: string
  profile: ModelCapability
  projectId: string
}

export async function nodeProfiles(workspaceId: string, kind: string) {
  const purpose = nodePurpose(kind)
  const profiles = await fetchModelCapabilities(modelSettingsBase(workspaceId, 'ic'), purpose)
  return profiles.filter(
    (p) =>
      p.purpose === purpose &&
      p.available &&
      p.authorization.authorized &&
      p.authorization.state === 'active' &&
      (p.authorization.expiresAt === null || Date.parse(p.authorization.expiresAt) > Date.now()) &&
      (purpose !== 'media.generate' || p.capabilities.includes('generation.' + kind)),
  )
}

async function request(path: string, body?: unknown) {
  const result = await requestImageJson(
    path,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
    '节点请求失败',
  )
  if (!result.ok) throw new Error(result.error.code + ' · ' + result.error.message)
  if (result.payload.status !== 'ok') throw new Error('节点回执无效')
  return result.payload
}

function receipt(invocation: ModelInvocation, profile: ModelCapability, id: string | null, output: string) {
  if (
    invocation.profileKey !== profile.profileKey ||
    invocation.configVersion !== profile.configVersion ||
    invocation.modelId !== profile.modelId ||
    invocation.provider !== profile.provider ||
    invocation.purpose !== profile.purpose ||
    (id && id !== invocation.invocationId)
  )
    throw new Error('模型或任务回执不匹配')
  return { id: invocation.invocationId, status: invocation.status, output: invocation.error?.code ?? output }
}

async function synthesize(base: string, body: Record<string, unknown>, id: string | null) {
  const path = base + '/speech/syntheses'
  const payload = id ? await request(path + '/' + encodeURIComponent(id)) : await request(path, body)
  const value = asRecord(payload.synthesis)
  const key = field(value?.synthesisId)
  if (!value || !key || (id && key !== id)) throw new Error('语音任务不匹配')
  verifySpeech(body, value)
  const output = audioVersion(value)
  return { id: key, status: field(value.status), output }
}

async function generate(run: NodeRun, body: Record<string, unknown>, id: string | null) {
  const { workspaceId, projectId, profile } = run
  if (!projectId) throw new Error('请选择可写项目')
  const path = imageCreationProjectBase(workspaceId, projectId) + '/models/generate'
  const count = Number(body.count)
  if (!id) {
    await preflight(path, body, profile)
    await currentCanvas(run)
  }
  if (body.kind === 'video') return generateVideo(run, body, id)
  const payload = id
    ? await request(path + '/' + encodeURIComponent(id) + '?kind=image&count=' + count)
    : await request(path, body)
  const result = parseImageGenerationEnvelope(payload, count, id ? 'collect' : 'generate')
  if (!result) throw new Error('生成张数或归档不匹配')
  return receipt(result.invocation, profile, id, result.registered.map((r) => r.versionId).join('、'))
}

async function dispatch(run: NodeRun, kind: string, body: Record<string, unknown>, id: string | null) {
  const base = modelSettingsBase(run.workspaceId, 'ic')
  if (kind === 'audio') return synthesize(base.slice(0, -'/models'.length), body, id)
  if (kind === 'text') {
    const invocation = id
      ? await fetchModelInvocation(base, id)
      : (await submitModelInvocation(base, body as Parameters<typeof submitModelInvocation>[1])).invocation
    return receipt(invocation, run.profile, id, field(asRecord(invocation.output)?.text))
  }
  return generate(run, body, id)
}

export async function runNode(run: NodeRun, knownId?: string) {
  const { workspaceId, nodeId, draft, profile } = run
  const doc = await currentCanvas(run)
  const plan = planNode(doc, nodeId, draft)
  const meta = doc.nodes.find((n) => n.id === nodeId)?.metadata ?? {}
  const current = (await nodeProfiles(workspaceId, plan.kind)).find(
    (p) => p.profileKey === profile.profileKey,
  )
  if (!current || !sameModel(current, profile)) throw new Error('模型授权或版本已变化，请重新选择')
  const requestBody = nodeRequest(plan, meta, profile)
  const key = await requestKey(run, requestBody)
  const id = knownId ?? sessionStorage.getItem(key)
  const result = await dispatch(run, plan.kind, { ...requestBody, idempotencyKey: key }, id)
  sessionStorage.setItem(key, result.id)
  if (result.status === 'succeeded' && !result.output.trim())
    throw new Error('任务返回空结果，请核对原单 ' + result.id)
  return result
}

function verifySpeech(body: Record<string, unknown>, value: Record<string, unknown>) {
  const expected = asRecord(body.synthesis)
  if (
    value.profileKey !== asRecord(body.model)?.profileKey ||
    value.text !== expected?.text ||
    value.voice !== expected?.voice ||
    value.rate !== expected?.rate
  )
    throw new Error('语音回执不匹配')
}
function audioVersion(value: Record<string, unknown>) {
  const audio = asRecord(value.audio)
  return Number(audio?.byteSize) > 0 && field(audio?.contentType).startsWith('audio/')
    ? field(audio?.versionId)
    : ''
}

async function generateVideo(run: NodeRun, body: Record<string, unknown>, id: string | null) {
  const { workspaceId, projectId, profile } = run
  const count = Number(body.count)
  const result = id
    ? await collectVideoGeneration(workspaceId, projectId, id)
    : await submitVideoGeneration(workspaceId, projectId, body as Parameters<typeof submitVideoGeneration>[2])
  const versions = result.registered.map((r) => r.version.versionId)
  const ok =
    result.generation?.kind === 'video' &&
    result.generation.artifacts.length === count &&
    versions.length === count
  return receipt(result.invocation, profile, id, ok ? versions.join('、') : '')
}

async function requestKey(run: NodeRun, requestBody: Record<string, unknown>) {
  const { workspaceId, canvas, nodeId, profile } = run
  const scope = [
    workspaceId,
    canvas.id,
    nodeId,
    run.projectId,
    profile.provider,
    profile.modelId,
    profile.configVersion,
    requestBody,
  ]
  return 'ic003-' + (await sha256Hex(new TextEncoder().encode(JSON.stringify(scope))))
}

function sameModel(a: ModelCapability, b: ModelCapability) {
  return a.modelId === b.modelId && a.configVersion === b.configVersion && a.provider === b.provider
}

async function preflight(path: string, body: Record<string, unknown>, profile: ModelCapability) {
  const count = Number(body.count)
  const check = asRecord((await request(path + '/preflight', body)).preflight)
  if (
    check?.profileKey !== profile.profileKey ||
    check.configVersion !== profile.configVersion ||
    check.kind !== body.kind ||
    check.count !== count
  )
    throw new Error('预检与节点参数不一致')
}

async function currentCanvas({ workspaceId, canvas }: NodeRun) {
  const latest = await openCanvas(workspaceId, canvas.id)
  if (!latest.ok) throw new Error(latest.error.message)
  if (latest.value.version !== canvas.version || latest.value.status !== 'active')
    throw new Error('画布已变更，请刷新并核对连线')
  return latest.value.document
}
