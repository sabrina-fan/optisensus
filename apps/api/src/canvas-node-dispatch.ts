import type { PlatformGatewayService } from './platform-gateway.service.js'
import { modelTrace } from './model-gateway-budget.js'
import { parseSpeechSynthesisBody } from './mp-006-contract.ts'
import { parseGenerationBody } from './mp-005-contract.ts'
import { resolveGenerationInput } from './mp-005-generation.ts'
import { canonicalJson, sha256Hex } from './mp-003-contract.js'
import { randomUUID } from 'node:crypto'
import { isIdentifier } from './access-policy.js'
import { assetLibraryHolderId } from './asset-records.js'
import { isRecord } from './mp-005-contract-base.ts'
import type { ModelGatewayService } from './model-gateway.service.js'
import type { VideoOrderApi } from './video-order-api.js'
import type { SpeechGatewayService } from './speech-gateway.service.js'
import type { CanvasRoute } from './canvas-http-scope.js'
import { invalidNode, type NodeContext, type VerifiedOutput } from './canvas-node-binding.ts'
import type { Order } from './canvas-node-orders.ts'

export type Gateways = {
  route: CanvasRoute
  gateway: PlatformGatewayService
  models: ModelGatewayService
  video: VideoOrderApi
  speech: SpeechGatewayService
}
type Output = VerifiedOutput
export type Receipt = { id: string; status: string; outputs: Output[] }

async function voiceAsset(ctx: NodeContext, projectId: string, audio: unknown): Promise<Output> {
  if (!isRecord(audio)) invalidNode()
  const { versionId, sha256, byteSize, contentType } = audio
  if (
    !isIdentifier(versionId) ||
    typeof sha256 !== 'string' ||
    typeof byteSize !== 'number' ||
    (contentType !== 'audio/wav' && contentType !== 'audio/mpeg')
  )
    invalidNode()
  const { workspaceId, ownerNamespace, userId } = ctx.scope
  await ctx.check(projectId)
  const existing = await ctx.assets.versionLinkByPlatformId(versionId, workspaceId, ownerNamespace)
  if (existing) return { assetId: existing.assetId, versionId, sha256, byteSize, contentType }
  const assetId = 'asset_' + randomUUID()
  const caller = { ownerNamespace, actorId: userId }
  const holder = assetLibraryHolderId(assetId)
  await ctx.platform.acquireHold(caller, versionId, holder)
  let kept = false
  try {
    const saved = await ctx.assets.registerGeneratedArtifact({
      workspaceId,
      ownerNamespace,
      projectId,
      assetId,
      linkId: 'link_' + randomUUID(),
      category: 'audio',
      purpose: 'output',
      platformVersionId: versionId,
      digest: sha256,
      byteSize,
      mediaType: contentType,
      assetName: '生成语音',
      fileName: contentType === 'audio/wav' ? 'voice.wav' : 'voice.mp3',
    })
    kept = saved.asset.id === assetId
    return { assetId: saved.asset.id, versionId, sha256, byteSize, contentType }
  } finally {
    if (!kept) await ctx.platform.releaseHold(caller, versionId, holder)
  }
}

function scopeOf(o: Order, projectId: string) {
  return { workspaceId: o.workspaceId, ownerNamespace: o.ownerNamespace, projectId, workbench: 'ic' as const }
}
async function visual(ctx: NodeContext, g: Gateways, o: Order) {
  const route = { ...g.route, projectId: o.projectId }
  const body = o.snapshot.parameters
  if (!isRecord(body)) invalidNode()
  if (o.kind === 'video') return videoOrder(g, o, body)
  if (!o.taskId && body.count === 1 && body.expectedModel)
    return (await g.models.recoverImage(route, body)).body
  const parsed = parseGenerationBody(body)
  if (!parsed) invalidNode()
  const scope = scopeOf(o, o.projectId)
  const actual = await g.gateway.recoverModelOrder(scope, {
    userId: o.userId,
    profileKey: parsed.profileKey,
    idempotencyKey: o.requestKey,
    operation: parsed.purpose,
    invocationId: o.taskId,
  })
  if (!actual) return null
  const input = await resolveGenerationInput(ctx.assets, scope, parsed)
  if (actual.inputDigest !== sha256Hex(canonicalJson(input))) invalidNode()
  return (
    await g.models.collectGeneratedArtifacts(route, actual.invocationId, {
      kind: 'image',
      count: String(parsed.count),
    })
  ).body
}

async function voice(g: Gateways, o: Order) {
  if (o.taskId) {
    const reply = await g.speech.getSynthesis(g.route, o.taskId)
    if (!isRecord(reply.body) || !isRecord(reply.body.synthesis)) invalidNode()
    return reply.body.synthesis
  }
  const body = parseSpeechSynthesisBody(o.snapshot.parameters)
  if (!body) invalidNode()
  return g.gateway
    .forSpeech(scopeOf(o, ''), o.userId)
    .lookupSynthesis({ ownerNamespace: o.ownerNamespace, actorId: o.userId }, body, modelTrace())
}

function output(value: unknown, artifact: unknown) {
  if (
    !isRecord(value) ||
    !isIdentifier(value.assetId) ||
    !isRecord(value.version) ||
    !isIdentifier(value.version.versionId)
  )
    invalidNode()
  if (
    !isRecord(artifact) ||
    artifact.platformVersionId !== value.version.versionId ||
    typeof artifact.digest !== 'string' ||
    typeof artifact.byteSize !== 'number' ||
    typeof artifact.mediaType !== 'string'
  )
    invalidNode()
  return {
    assetId: value.assetId,
    versionId: value.version.versionId,
    sha256: artifact.digest,
    byteSize: artifact.byteSize,
    contentType: artifact.mediaType,
  }
}

export async function dispatchNode(ctx: NodeContext, g: Gateways, o: Order): Promise<Receipt | null> {
  await ctx.check(o.projectId)
  const params = o.snapshot.parameters
  if (!isRecord(params)) invalidNode()
  if (o.kind === 'audio') return audioReceipt(ctx, g, o, params)
  const reply = await visual(ctx, g, o)
  if (!reply) return null
  return visualReceipt(reply, params)
}
async function audioReceipt(ctx: NodeContext, g: Gateways, o: Order, params: Record<string, unknown>) {
  const item = await voice(g, o)
  if (!item) return null
  if (
    !isIdentifier(item.synthesisId) ||
    typeof item.status !== 'string' ||
    !isRecord(params.synthesis) ||
    item.text !== params.synthesis.text ||
    item.voice !== params.synthesis.voice ||
    item.rate !== params.synthesis.rate
  )
    invalidNode()
  return {
    id: item.synthesisId,
    status: item.status,
    outputs: item.status === 'succeeded' ? [await voiceAsset(ctx, o.projectId, item.audio)] : [],
  }
}

function visualReceipt(reply: unknown, params: Record<string, unknown>) {
  if (!isRecord(reply) || !isRecord(reply.invocation) || !Array.isArray(reply.registered)) invalidNode()
  const { invocationId: id, status, profileKey } = reply.invocation
  if (!isIdentifier(id) || typeof status !== 'string' || profileKey !== params.profileKey) invalidNode()
  const artifacts = artifactsOf(reply.generation)
  const outputs = reply.registered.map((value, index) => output(value, artifacts[index]))
  if (!validCount(status, outputs, params.count)) invalidNode()
  return { id, status, outputs }
}
function validCount(status: string, outputs: Output[], count: unknown) {
  return !(
    status === 'succeeded' &&
    (outputs.length !== count ||
      !outputs.length ||
      new Set(outputs.map((out) => out.versionId)).size !== outputs.length)
  )
}

function artifactsOf(generation: unknown): unknown[] {
  return isRecord(generation) && Array.isArray(generation.artifacts) ? generation.artifacts : []
}

function videoOrder(g: Gateways, o: Order, body: Record<string, unknown>) {
  const route = { ...g.route, projectId: o.projectId }
  if (o.taskId) return g.video.read(route, { invocationId: o.taskId }, false)
  if (typeof body.purpose !== 'string') invalidNode()
  return g.video.resume(route, body.purpose, o.requestKey)
}
