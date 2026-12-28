import { forOpening } from '../access-records.ts'
import { Inject, Injectable } from '@nestjs/common'
import { isDeepStrictEqual } from 'node:util'
import { AccessDatabaseService } from '../access-database.service.js'
import { canWriteRole } from '../access-policy.js'
import { AssetDatabaseService } from '../asset-database.service.js'
import { CanvasDatabaseService } from '../canvas-database.service.js'
import { CanvasAssistantDatabaseService } from '../canvas-assistant-database.service.js'
import { digest, turnId } from '../canvas-assistant/turn-key.js'
import { checkFiles } from '../canvas-assistant/media-scenes.js'
import type { CanvasAssistantStore } from '../canvas-assistant-store/index.js'
import { isRecord } from '../mp-005-contract-base.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import { canonicalJson, sha256Hex } from '../mp-003-contract-common.js'
import { PopostPlatformService } from '../popost/platform.service.js'
import { preparePrivateBuild, type PrivateInput } from '../hypit/private-build.js'
import { denied, id, invalid, stale } from './policy.js'
import type { Run, Scope, Snapshot, SourceRequest } from './types.js'

const tool = 'hypit_build_svml'
function environment() {
  const price: Snapshot['price'] =
    process.env.OPTISENSUS_HYPIT_PRICE === 'internal-no-charge' ? 'internal-no-charge' : 'unknown'
  const license: Snapshot['license'] =
    process.env.OPTISENSUS_HYPIT_LICENSE === 'internal-synthetic' ? 'internal-synthetic' : 'unapproved'
  return { image: process.env.OPTISENSUS_RENDER_SANDBOX_IMAGE ?? '', price, license }
}
type Source = Omit<Snapshot, 'plan' | 'image' | 'price' | 'license'>
function assistantScope({ workspaceId, ownerNamespace, workbench, userId }: Scope) {
  return { workspaceId, ownerNamespace, workbench, userId }
}
type Turn = NonNullable<Awaited<ReturnType<CanvasAssistantStore['readTurn']>>>
function confirmation(proposal: Turn, receipt: Turn) {
  const call = proposal.body.toolResults.at(-1)
  const result = receipt.body.toolResults.at(-1)
  if (call?.name !== tool || result?.name !== tool || call.callId !== result.callId) denied()
  if (
    call.result.status !== 'awaiting_confirmation' ||
    result.result.status !== 'succeeded' ||
    result.result.checkOnly !== true
  )
    denied()
  if (!isRecord(call.result.arguments)) denied()
  return call.result.arguments
}
function grantFor(proposal: Turn, receipt: Turn, version: number) {
  const grantId = proposal.conversation.grantId
  if (
    !grantId ||
    receipt.conversation.grantId !== grantId ||
    proposal.body.invocation.invocationId !== receipt.body.invocation.invocationId
  )
    denied()
  if (proposal.body.canvasVersion !== version || receipt.body.canvasVersion !== version) stale()
  return grantId
}
function bindings(proposal: Turn, receipt: Turn, owner: Scope, source: SourceRequest) {
  const { proposalTurnKey: turnKey, expectedVersion } = source
  const images = Object.fromEntries(source.images.map((i) => [i.name, i.nodeId]))
  const input = { turnKey, projectId: owner.projectId, expectedVersion, options: { images } }
  if (receipt.fingerprint !== digest([proposal.fingerprint, input])) denied()
  const binding: unknown = Reflect.get(receipt.conversation, 'media')
  if (!isRecord(binding) || binding.projectId !== owner.projectId || !Array.isArray(binding.assets)) denied()
  return binding.assets as unknown[]
}
async function checkedProposal(store: CanvasAssistantStore, owner: Scope, source: SourceRequest) {
  const scope = assistantScope(owner)
  const { canvasId, proposalTurnKey: turnKey } = source
  const origin = turnId(scope, canvasId, turnKey)
  const decision = turnId(scope, canvasId, 'media-' + digest(origin))
  const read = (key: string) => store.readTurn({ scope, canvasId, id: key })
  const [proposal, receipt] = await Promise.all([read(origin), read(decision)])
  if (!proposal || !receipt) denied()
  const grantId = grantFor(proposal, receipt, source.expectedVersion)
  const args = confirmation(proposal, receipt)
  const grant = await store.getGrant({ scope, canvasId, grantId })
  if (grant?.status !== 'active' || !grant.allowedTools.includes(tool)) denied()
  const assets = bindings(proposal, receipt, owner, source)
  const files = Object.fromEntries(checkFiles(args).map((file) => [file.name, file.content]))
  return { files, entryFile: id(args.entryFile), grant, assets }
}
function checkImage(
  media: { mimeType: string; sha256?: string; bytes: number },
  sample: { mediaType: string; digest: string },
) {
  if (
    media.mimeType !== sample.mediaType ||
    media.sha256 !== sample.digest ||
    !['image/png', 'image/jpeg'].includes(sample.mediaType)
  )
    denied()
  if (!Number.isSafeInteger(media.bytes) || media.bytes <= 0) invalid()
}
function validateBindings(actual: unknown[], inputs: Source['inputs']) {
  const expected = inputs.map(({ nodeId, assetId, versionId }) => ({ nodeId, assetId, versionId }))
  const keys = (items: unknown[]) => new Set(items.map(canonicalJson))
  // 旧检查会在准备和执行两个阶段记录同一个节点。
  if (!isDeepStrictEqual(keys(actual), keys(expected))) denied()
}

export function snapshotDigest(scope: Scope, snapshot: Snapshot) {
  return sha256Hex(canonicalJson({ scope: assistantScope(scope), projectId: scope.projectId, snapshot }))
}

@Injectable()
export class HypitSources {
  constructor(
    @Inject(AccessDatabaseService) private readonly access: AccessDatabaseService,
    @Inject(CanvasAssistantDatabaseService) private readonly assistants: CanvasAssistantDatabaseService,
    @Inject(CanvasDatabaseService) private readonly canvases: CanvasDatabaseService,
    @Inject(AssetDatabaseService) private readonly assets: AssetDatabaseService,
    @Inject(PopostPlatformService) private readonly platform: PopostPlatformService,
  ) {}

  private async writable({ workspaceId, ownerNamespace, projectId, userId }: Scope) {
    const db = await this.access.store()
    const entitlement = await db.entitlementFor(workspaceId, 'ic')
    const member = forOpening(await db.membershipFor(workspaceId, userId), entitlement)
    if (!member || !canWriteRole(member.role) || !(await db.workspaceById(workspaceId))) denied()
    if (entitlement?.ownerNamespace !== ownerNamespace) denied()
    if (!(await db.projectFor(workspaceId, 'ic', ownerNamespace, projectId))) denied()
  }

  private async source(scope: Scope, source: SourceRequest): Promise<Source> {
    await this.writable(scope)
    const { files, entryFile, grant, assets } = await checkedProposal(
      await this.assistants.store(),
      scope,
      source,
    )
    const { workspaceId, ownerNamespace, workbench } = scope
    const canvas = await (
      await this.canvases.store()
    )
      .open({ scope: { workspaceId, ownerNamespace, workbench }, projectId: source.canvasId })
      .catch(() => denied())
    if (canvas.version !== source.expectedVersion) stale()
    const inputs: Source['inputs'] = []
    const store = await this.assets.store()
    for (const item of source.images) {
      if (!grant.allowedNodeIds.includes(item.nodeId)) denied()
      const node = canvas.document.nodes.find((n) => n.id === item.nodeId)
      if (node?.type !== 'image' || node.metadata.status !== 'success') denied()
      const ref = node.metadata.assetReference
      const media = canvas.document.media.find((m) => m.storageKey === node.metadata.storageKey)
      if (!isRecord(ref) || !media) denied()
      const assetId = id(ref.assetId),
        versionId = id(ref.versionId)
      const sample = await resolveAuthorizedSample(store, scope, assetId, versionId)
      checkImage(media, sample)
      inputs.push({
        ...item,
        assetId,
        versionId,
        bytes: media.bytes,
        sha256: sample.digest,
        mimeType: sample.mediaType,
      })
    }
    validateBindings(assets, inputs)
    return { source, grantId: grant.id, revision: grant.revision, files, entryFile, inputs }
  }

  async authorize(run: Run, current: boolean) {
    const { snapshot } = run
    if (run.snapshotSha256 !== snapshotDigest(run, snapshot)) denied()
    if (current) {
      const fresh = await this.source(run, snapshot.source)
      if (!isDeepStrictEqual({ ...fresh, plan: snapshot.plan, ...environment() }, snapshot)) stale()
      return
    }
    await this.writable(run)
    const { grant } = await checkedProposal(await this.assistants.store(), run, snapshot.source)
    if (grant.revision !== snapshot.revision) denied()
    const store = await this.assets.store()
    for (const item of snapshot.inputs) {
      if (!grant.allowedNodeIds.includes(item.nodeId)) denied()
      const sample = await resolveAuthorizedSample(store, run, item.assetId, item.versionId)
      if (sample.digest !== item.sha256) denied()
    }
  }

  async materialize(scope: Scope, checked: Source): Promise<PrivateInput> {
    const { workspaceId, ownerNamespace, projectId } = scope
    const { files, entryFile, inputs, source } = checked
    const images: Record<string, Buffer> = {}
    if (inputs.reduce((sum, i) => sum + i.bytes, 0) > 64 * 1024 * 1024) invalid()
    for (const i of inputs) {
      const { version, bytes } = await this.platform.downloadInput(
        this.platform.callerOf(scope),
        i.versionId,
        'POPOST_MEDIA_INVALID',
      )
      if (
        version.status !== 'ready' ||
        version.versionId !== i.versionId ||
        version.sha256 !== i.sha256 ||
        bytes.length !== i.bytes ||
        version.contentType !== i.mimeType
      )
        denied()
      images[i.name] = bytes
    }
    return {
      project: { workspaceId, ownerNamespace, projectId, projectVersion: source.expectedVersion },
      files,
      entryFile,
      images,
    }
  }

  async prepare(scope: Scope, source: SourceRequest): Promise<Snapshot> {
    const checked = await this.source(scope, source)
    const input = await this.materialize(scope, checked)
    const plan = await preparePrivateBuild(input).catch(() => invalid())
    return { ...checked, plan, ...environment() }
  }
}
