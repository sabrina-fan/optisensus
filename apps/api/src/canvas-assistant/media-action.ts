import { AccessError } from '../access-policy.js'
import type { AssetDatabaseService } from '../asset-database.service.js'
import type { PlatformGatewayService } from '../platform-gateway.service.js'
import type { CanvasProject } from '../canvas/index.js'
import { resolveFrameSource } from '../canvas-frame-request.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { platformTraceId } from '../mp-005-contract.js'
import type { AssistantScope } from './types.js'
import type { AssistantRoute } from '../canvas-assistant-http.js'
import { deniedMedia, identifier, fields } from './media.js'

export type MediaBase = Pick<MediaRequest, 'canvas' | 'services' | 'store'> & { scope: AssistantScope }
type MediaServices = {
  ledger?: import('./hypit-ledger.js').HypitLedger
  tiles?: import('./hypit-runtime.js').TileTools
  runtime?: (source: Source) => import('./hypit-runtime.js').RunInput['runtime']
  videoOrders: import('../video-order-api.js').VideoOrderApi
  models: import('../model-gateway.service.js').ModelGatewayService
  workbench: import('../workbench-access.service.js').WorkbenchAccessService
  openCanvas: () => Promise<CanvasProject>
  inspection: (source: Source) => import('../hypit-remake/inspect.js').Inspection
  popost: import('../popost/http.service.js').PopostHttpService

  depth: import('../depth.service.js').DepthService
  platform: import('../popost/platform.service.js').PopostPlatformService
  remake: import('../remake.service.js').RemakeService
  plans: import('../remake-plan/http.service.js').RemakePlanHttpService

  assets: AssetDatabaseService
  gateway: PlatformGatewayService
}
export type MediaRequest = {
  services: MediaServices
  scope: AssistantScope & { projectId: string }
  route: AssistantRoute & { projectId: string }
  canvas: CanvasProject
  key: string
  name: string
  args: Record<string, unknown>
  options: Record<string, unknown>
  allowedNodeIds: string[]
  binding: import('./types.js').HistoryBinding
  store: import('../canvas-assistant-store/index.js').CanvasAssistantStore
  expectedVersion: number
  grantId: string
  recovering: boolean
}
export type Outcome = {
  status: 'succeeded' | 'failed' | 'pending' | 'cancelled' | 'rejected' | 'draft' | 'partial'
  [key: string]: unknown
}

export async function videoSource(
  req: Pick<MediaRequest, 'canvas' | 'scope' | 'services' | 'args' | 'binding' | 'allowedNodeIds'>,
) {
  const { canvas, scope, services } = req
  const assetStore = await services.assets.store()
  const sourceNodeId = identifier(req.args.nodeId ?? req.args.referenceNodeId)
  const { media, link, asset, sourceNode } = await resolveFrameSource({
    document: canvas.document,
    sourceNodeId,
    assetStore,
    ...scope,
  })
  const versionId = link.platformVersionId
  await resolveAuthorizedSample(assetStore, scope, asset.id, versionId)
  const ref = sourceNode.metadata.assetReference
  if (!ref || typeof ref !== 'object' || Array.isArray(ref) || ref.versionId !== versionId) deniedMedia()
  if (media.sha256 !== link.sha256 || media.bytes !== link.byteSize) deniedMedia()
  if (!req.allowedNodeIds.includes(sourceNodeId) || sourceNode.metadata.status !== 'success') deniedMedia()
  req.binding.assets.push({ nodeId: sourceNodeId, assetId: asset.id, versionId })
  return { assetId: asset.id, versionId, sha256: link.sha256, byteSize: link.byteSize }
}

export type Source = Awaited<ReturnType<typeof videoSource>>
export async function transcribe(req: MediaRequest, source: Source): Promise<Outcome> {
  const { services, scope, args, key, options } = req
  fields(options, ['profileKey'])
  const profileKey = identifier(options.profileKey)
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  const speech = services.gateway.forSpeech(scope, scope.userId)
  const trace = platformTraceId(undefined)
  const readGrant = { sha256: source.sha256, byteSize: source.byteSize, objectVersion: source.versionId }
  const parameters = args.language ? { language_hints: [args.language] } : {}
  const model = { purpose: 'speech.transcribe', profileKey, parameters }
  const request = { idempotencyKey: key, model, source: { readGrant } }
  async function start() {
    if (req.recovering) {
      try {
        return await speech.lookupTranscription(caller, request, trace)
      } catch (error) {
        if (!(error instanceof AccessError) || error.code !== 'SPEECH_NOT_FOUND') throw error
      }
    }
    const grant = await services.gateway.forAssets().issueReadGrant(caller, source.versionId, 'transfer')
    if (grant.versionId !== source.versionId || grant.purpose !== 'transfer' || grant.method !== 'GET')
      deniedMedia()
    return speech.submitTranscription(
      caller,
      { ...request, source: { readGrant: { ...readGrant, url: grant.url, expiresAt: grant.expiresAt } } },
      trace,
      req.recovering ? 'retry-original' : undefined,
    )
  }
  const first = await start()
  const view = req.recovering ? await speech.getTranscription(caller, first.transcriptionId, trace) : first
  if (
    view.source.sha256 !== source.sha256 ||
    view.source.byteSize !== source.byteSize ||
    view.transcriptionId !== first.transcriptionId ||
    view.source.objectVersion !== source.versionId ||
    view.profileKey !== profileKey
  )
    deniedMedia()
  return transcript(view)
}
function transcript(
  view: Awaited<ReturnType<ReturnType<PlatformGatewayService['forSpeech']>['getTranscription']>>,
): Outcome {
  const receipt = { transcriptionId: view.transcriptionId, usageId: view.usageId }
  if (view.status === 'failed' || view.status === 'cancelled')
    return { ...receipt, status: view.status, code: view.error?.code }
  if (view.status !== 'succeeded') return { ...receipt, status: 'pending' }
  if (!view.timeline) return { ...receipt, status: 'failed', code: 'missing_timeline' }
  const words = view.timeline.sentences.flatMap((s) =>
    s.words.map(({ text, punctuation, beginMs, endMs, timingGap }) => ({
      text,
      punctuation,
      beginMs,
      endMs,
      timingGap,
    })),
  )
  return { ...receipt, status: 'succeeded', text: view.timeline.text, words }
}
