import { fetchImageCreationProfiles, type ImageProfile } from '../../image-creation-capabilities.ts'
import { sha256Hex } from '../../canvas-archive-wire.ts'
import { openCanvas, saveCanvasDocument } from '../../canvas-archive-client.ts'
import type { CanvasProject } from '../../canvas-archive-types.ts'
import { asRecord } from '../../identity-client.ts'
import { lookupImagePart } from '../../image-creation-client.ts'
import { requestImageJson, imageCreationProjectBase } from '../../image-creation-http.ts'
import { parseImageGenerationEnvelope } from '../../image-creation-parse.ts'
import {
  fetchModelCapabilities,
  modelSettingsBase,
  submitModelInvocation,
  fetchModelInvocation,
} from '../../model-settings-client.ts'
import { parseInvocationSubmitEnvelope } from '../../model-settings-envelopes.ts'
import type { ModelCapability, ModelInvocation } from '../../model-settings-types.ts'
import { fetchVideoCreationModels } from '../../video-generation-client.ts'
import { jimengIssue } from '../../video-generation-tasks.ts'
import { nodeVideo } from './canvas-node-video.ts'
import { appendTextResult, field, planNode, textTargetCount } from './canvas-node-plan.ts'
import { nodePurpose, nodeRequest, type VideoOptions } from './canvas-node-request.ts'

type ImagePart = {
  source: string
  actor: string
  index: number
  recover: boolean
  beforeSend: () => void
}

export type NodeRun = {
  workspaceId: string
  canvas: CanvasProject
  nodeId: string
  draft: string
  systemPrompt?: string
  workspacePrompt?: string
  previewSystem?: string
  verifyPrompt?: () => Promise<void>
  textCount?: number
  videoOptions?: VideoOptions
  profile: ImageProfile
  imageCount?: number
  splitTotal?: number
  part?: ImagePart
  projectId: string
}

async function imageProfiles(workspaceId: string) {
  const reply = await fetchImageCreationProfiles(workspaceId)
  if (!reply.ok) throw new Error(reply.error.message)
  return reply.value
}

export async function nodeProfiles(workspaceId: string, kind: string): Promise<ImageProfile[]> {
  if (kind === 'video') return fetchVideoCreationModels(workspaceId)
  const purpose = nodePurpose(kind)
  const profiles: ImageProfile[] =
    kind === 'image'
      ? await imageProfiles(workspaceId)
      : await fetchModelCapabilities(modelSettingsBase(workspaceId, 'ic'), purpose)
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
  return {
    id: invocation.invocationId,
    status: invocation.status,
    output: receiptText(invocation, output),
  }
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

async function generate(
  run: NodeRun,
  body: Record<string, unknown>,
  id: string | null,
  reserve: () => Promise<void>,
) {
  const { workspaceId, projectId, profile } = run
  if (!projectId) throw new Error('请选择可写项目')
  const path = imageCreationProjectBase(workspaceId, projectId) + '/models/generate'
  const count = Number(body.count)
  if (body.kind === 'video') {
    const result = await nodeVideo(run, body, id, async () => {
      if (!body.shots && !body.elements) await preflight(path, body, profile)
      await authorizedProfile(run, 'video')
      await currentCanvas(run)
      await reserve()
    })
    return receipt(result.invocation, profile, id, result.output)
  }
  if (!id) {
    await preflight(path, body, profile)
    await authorizedProfile(run, field(body.kind))
    await currentCanvas(run)
    await reserve()
  }
  const payload = id
    ? await request(path + '/' + encodeURIComponent(id) + '?kind=image&count=' + count)
    : await request(path, body)
  const result = parseImageGenerationEnvelope(payload, count, id ? 'collect' : 'generate')
  if (!result) throw new Error('生成张数或归档不匹配')
  return receipt(result.invocation, profile, id, result.registered.map((r) => r.versionId).join('、'))
}

async function dispatch(
  run: NodeRun,
  kind: string,
  body: Record<string, unknown>,
  id: string | null,
  reserve: () => Promise<void>,
) {
  const base = modelSettingsBase(run.workspaceId, 'ic')
  if (kind === 'audio') return synthesize(base.slice(0, -'/models'.length), body, id)
  if (kind === 'text' && !id) await reserve()
  if (kind === 'text' && body.references) return vision(run, body, id)
  if (kind === 'text') {
    const invocation = id
      ? await fetchModelInvocation(base, id)
      : (await submitModelInvocation(base, body as Parameters<typeof submitModelInvocation>[1])).invocation
    return receipt(invocation, run.profile, id, field(asRecord(invocation.output)?.text))
  }
  return generate(run, body, id, reserve)
}

async function authorizedProfile({ workspaceId, profile, part }: NodeRun, kind: string) {
  const current = (await nodeProfiles(workspaceId, kind)).find((p) => p.profileKey === profile.profileKey)
  if (!current || !sameModel(current, profile) || (kind === 'video' && current.purpose !== profile.purpose))
    throw new Error('模型授权或版本已变化，请重新选择')
  if (part && current.imageLimit !== profile.imageLimit) throw new Error('单笔上限已变化，请刷新核对')
  return current
}

async function prepare(run: NodeRun) {
  const { nodeId, draft } = run
  const doc = await currentCanvas(run)
  const plan = planNode(doc, nodeId, draft)
  const node = doc.nodes.find((n) => n.id === nodeId)
  if (!node) throw new Error('生成节点已删除')
  const current = await authorizedProfile(run, plan.kind)
  const metadata =
    plan.kind === 'image' && run.imageCount !== undefined
      ? { ...node.metadata, count: run.imageCount }
      : node.metadata
  const requestBody = nodeRequest(plan, metadata, current, run.systemPrompt, run.videoOptions)
  const actor = plan.kind === 'text' && plan.references.length ? await visionActor(run) : undefined
  return {
    actor: run.part?.actor ?? actor,
    plan,
    requestBody,
    node,
    metadata,
    count: textTargetCount(node, run.textCount),
    doc,
  }
}

export async function runNode(run: NodeRun, knownId?: string) {
  const prepared = await prepare(run)
  if (prepared.count !== 1) throw new Error('请按配置数量提交文本')
  return execute(run, prepared, run.part?.index ?? 0, knownId)
}

export async function runNodes(run: NodeRun, previous?: NodeResult[]) {
  const first = await prepare(run)
  if (previous && previous.length !== first.count) throw new Error('原单数量不一致')
  const results: NodeResult[] = []
  for (let i = 0; i < first.count; i++) {
    const prepared = i === 0 ? first : await prepare(run)
    if (prepared.actor !== first.actor) throw new Error('当前用户已变化')
    results.push(await execute(run, prepared, i, previous?.[i]?.id))
  }
  return results
}

type NodeResult = Awaited<ReturnType<typeof dispatch>>

// 用未加工作空间词的旧指纹找原单。发送前固定当时的词，回执丢失仍按原正文和原键恢复。
async function nodeOrder(run: NodeRun, prepared: Awaited<ReturnType<typeof prepare>>, index: number) {
  const { actor, plan, requestBody, metadata } = prepared
  const source = await requestKey(run, requestBody, index, actor)
  const slot = source + ':system'
  const pinned = pinnedSystem(source)
  const configured = pinned ?? run.workspacePrompt ?? ''
  const system = configured || run.systemPrompt?.trim() || ''
  if (run.previewSystem !== undefined && run.previewSystem !== system)
    throw new Error('原单系统提示词已变化，请重新核对输入')
  const body = system ? nodeRequest(plan, metadata, run.profile, system, run.videoOptions) : requestBody
  const key = body === requestBody ? source : await requestKey(run, body, index, actor)
  async function reserve() {
    if (run.workspacePrompt === undefined) return
    if (!run.verifyPrompt) throw new Error('请先核对系统提示词')
    await run.verifyPrompt()
    if (pinned === null && system === run.workspacePrompt) sessionStorage.setItem(slot, run.workspacePrompt)
  }
  return { body, key, reserve, source }
}

async function execute(
  run: NodeRun,
  prepared: Awaited<ReturnType<typeof prepare>>,
  index: number,
  knownId?: string,
) {
  const { actor, plan } = prepared
  const { body, key, reserve, source } = await nodeOrder(run, prepared, index)
  const id = sessionStorage.getItem(key)
  if (knownId && id !== knownId) throw new Error('原单与当前节点请求不一致')
  if (plan.kind === 'text' || plan.kind === 'audio') await currentCanvas(run)
  if (actor) await checkActor(run, actor)
  const requestBody = { ...body, idempotencyKey: key }
  const result = run.part
    ? await dispatchPart(run, run.part, requestBody, id, { reserve, source })
    : await dispatch(run, plan.kind, requestBody, id, reserve)
  if (actor) await checkActor(run, actor)
  sessionStorage.setItem(key, result.id)
  if (result.status === 'succeeded' && !result.output.trim())
    throw new Error('任务返回空结果，请核对原单 ' + result.id)
  return result
}

async function dispatchPart(
  run: NodeRun,
  part: ImagePart,
  body: Record<string, unknown>,
  id: string | null,
  { reserve, source }: { reserve: () => Promise<void>; source: string },
) {
  if (body.kind !== 'image' || body.count !== 1 || (part.index === 0 && part.source !== source))
    throw new Error('分张请求已变化')
  const { modelId, configVersion } = run.profile
  const pinned = { ...body, expectedModel: { modelId, configVersion } }
  if (part.recover && !id) {
    const result = await lookupImagePart(run.workspaceId, run.projectId, pinned)
    return receipt(result.invocation, run.profile, null, result.registered.map((r) => r.versionId).join('、'))
  }
  return generate(run, pinned, id, async () => {
    await reserve()
    await checkActor(run, part.actor)
    part.beforeSend()
  })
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

export function nodeScope(run: NodeRun, requestBody: Record<string, unknown>) {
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
  if (run.splitTotal) scope.push({ splitTotal: run.splitTotal })
  return scope
}

function pinnedSystem(source: string) {
  return sessionStorage.getItem(source + ':system') ?? (sessionStorage.getItem(source) ? '' : null)
}
export async function savedSystem(scope: string, visionProject: string) {
  const actor = visionProject ? await visionActor({ projectId: visionProject }) : undefined
  const source = await scopedKey(JSON.parse(scope), 0, actor)
  return { value: pinnedSystem(source), source, actor }
}
function requestKey(run: NodeRun, requestBody: Record<string, unknown>, index: number, actor?: string) {
  return scopedKey(nodeScope(run, requestBody), index, actor)
}
async function scopedKey(scope: unknown[], index: number, actor?: string) {
  if (actor) scope.push({ actor })
  if (index) scope.push(index)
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
    check.count !== count ||
    (body.aspectRatio !== undefined && check.aspectRatio !== body.aspectRatio) ||
    !matchesParameters(body.parameters, check.parameters) ||
    !matchesReferences(body.references, check.references)
  )
    throw new Error('预检与节点参数不一致')
}

async function currentCanvas({ workspaceId, canvas }: NodeRun) {
  const latest = await openCanvas(workspaceId, canvas.id)
  if (!latest.ok) throw new Error(latest.error.message)
  if (
    latest.value.id !== canvas.id ||
    latest.value.version !== canvas.version ||
    latest.value.status !== 'active'
  )
    throw new Error('画布已变更，请刷新并核对连线')
  return latest.value.document
}

function matchesParameters(expected: unknown, actual: unknown) {
  const parameters = asRecord(actual)
  return parameters && Object.entries(asRecord(expected) ?? {}).every(([k, v]) => parameters[k] === v)
}

function referenceType(role: unknown) {
  if (role === 'audio_reference') return 'audio/'
  if (role === 'video_reference') return 'video/'
  return 'image/'
}
function matchesReferences(expected: unknown, actual: unknown) {
  if (!Array.isArray(expected) || !Array.isArray(actual) || actual.length !== expected.length) return false
  return expected.every((item, index) => {
    const ref = asRecord(item)
    const checked = asRecord(actual[index])
    if (!ref || !checked || !field(checked.mediaType).startsWith(referenceType(ref.role))) return false
    return ['role', 'assetId', 'versionId'].every((k) => ref[k] === checked[k])
  })
}

export async function saveNodeText(run: NodeRun, previous: NodeResult[]) {
  const { plan, node, doc } = await prepare(run)
  if (plan.kind !== 'text') throw new Error('仅可写回文本')
  const results = await runNodes(run, previous)
  let next = doc
  for (const [i, result] of results.entries()) {
    if (result.status !== 'succeeded' || result.output !== previous[i]?.output)
      throw new Error('请重新查询原单')
    next = appendTextResult(next, node, result, plan.prompt)
  }
  if (next === doc) return
  const saved = await saveCanvasDocument(run.workspaceId, run.canvas.id, run.canvas.version, next)
  if (!saved.ok) throw new Error(saved.error.message)
}

async function visionActor(run: Pick<NodeRun, 'projectId'>) {
  if (!run.projectId) throw new Error('请选择图片所在的可写项目')
  const reply = await requestImageJson('/api/auth/get-session')
  const id = reply.ok && field(asRecord(reply.payload.user)?.id)
  if (!id) throw new Error('请重新登录后核对图片权限')
  return id
}

async function checkActor(run: NodeRun, actor: string) {
  if ((await visionActor(run)) !== actor) throw new Error('当前用户已变化，请刷新画布')
}

// 查询和写回走只查入口，仍须重新核对项目授权与素材版本。
async function vision(run: NodeRun, body: Record<string, unknown>, id: string | null) {
  const path = imageCreationProjectBase(run.workspaceId, run.projectId) + '/models/vision'
  const result = parseInvocationSubmitEnvelope(await request(id ? path + '/recover' : path, body))
  if (!result) throw new Error('看图回执无效，请按原输入恢复')
  const { invocation } = result
  return receipt(invocation, run.profile, id, field(asRecord(invocation.output)?.text))
}

export function nodeErrorMessage(error: unknown) {
  if (!(error instanceof Error)) return '节点生成失败'
  const code = field(asRecord(error)?.code)
  return code ? code + ' · ' + error.message : error.message
}

function receiptText(invocation: ModelInvocation, output: string) {
  return jimengIssue(invocation)?.message ?? invocation.error?.code ?? output
}

export { promotionRequest, promoteDraft } from './canvas-node-draft.ts'

export { saveVideoField } from './canvas-node-video.ts'
