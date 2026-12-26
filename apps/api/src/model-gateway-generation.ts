import { randomUUID } from 'node:crypto'
import { AccessError, accessFail } from './access-policy.js'
import { assetLibraryHolderId } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import type { RegisterGeneratedArtifactInput } from './asset-store-types.js'
import { versionView } from './asset-views.js'
import type { ModelGatewayClient, ModelGatewayCaller } from './model-gateway.client.js'

type GenerationGateway = Pick<ModelGatewayClient, 'submitInvocation' | 'lookupInvocation'>
import type { ModelInvocationInput } from './mp-005-contract.js'
import {
  artifactAssetName,
  artifactCategory,
  artifactFileName,
  type ModelGenerationArtifact,
  type ModelGenerationOutput,
} from './mp-005-generation.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'

export type GeneratedRegistration = {
  readonly index: number
  readonly assetId: string
  readonly assetName: string
  readonly version: ReturnType<typeof versionView>
}

export type RegistrationScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
}

function uncertainSubmitFailure(error: unknown): boolean {
  return (
    error instanceof AccessError &&
    (error.code === 'PLATFORM_UNAVAILABLE' || error.code === 'PLATFORM_RESPONSE_INVALID')
  )
}

export async function submitGenerationWithLookup(
  client: GenerationGateway,
  caller: ModelGatewayCaller,
  input: ModelInvocationInput,
  traceId: string,
): Promise<{
  readonly invocation: Awaited<ReturnType<ModelGatewayClient['submitInvocation']>>['invocation']
  readonly replayed: boolean
}> {
  try {
    return await client.submitInvocation(caller, input, traceId)
  } catch (error) {
    if (!uncertainSubmitFailure(error)) throw error
    try {
      const invocation = await client.lookupInvocation(caller, input.idempotencyKey, traceId)
      return { invocation, replayed: true }
    } catch {
      throw error
    }
  }
}

function existingRegistration(
  asset: Awaited<ReturnType<AssetStore['assetById']>>,
  link: Awaited<ReturnType<AssetStore['versionLinkByPlatformId']>>,
  artifactIndex: number,
  projectId: string,
): GeneratedRegistration {
  if (!asset || !link || asset.projectId !== projectId || asset.status !== 'active') {
    accessFail('ASSET_FORBIDDEN', '素材不存在或无权访问', 403, 'generated_artifact_foreign')
  }
  return {
    index: artifactIndex,
    assetId: asset.id,
    assetName: asset.name,
    version: versionView(link),
  }
}

function registrationInput(
  scope: RegistrationScope,
  artifact: ModelGenerationArtifact,
  assetId: string,
  linkId: string,
): RegisterGeneratedArtifactInput {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.projectId,
    assetId,
    linkId,
    assetName: artifactAssetName(artifact.mediaType, artifact.index),
    category: artifactCategory(artifact.mediaType),
    purpose: 'output',
    platformVersionId: artifact.platformVersionId,
    digest: artifact.digest,
    byteSize: artifact.byteSize,
    mediaType: artifact.mediaType,
    fileName: artifactFileName(artifact.platformVersionId, artifact.mediaType),
  }
}

async function racedRegistration(
  store: AssetStore,
  scope: RegistrationScope,
  artifact: ModelGenerationArtifact,
): Promise<GeneratedRegistration | undefined> {
  const racedLink = await store
    .versionLinkByPlatformId(artifact.platformVersionId, scope.workspaceId, scope.ownerNamespace)
    .catch(() => null)
  if (!racedLink) return undefined
  const racedAsset = await store.assetById(racedLink.assetId, scope.workspaceId, scope.ownerNamespace)
  if (!racedAsset || racedAsset.projectId !== scope.projectId || racedAsset.status !== 'active') {
    return undefined
  }
  return existingRegistration(racedAsset, racedLink, artifact.index, scope.projectId)
}

async function registerArtifact(
  store: AssetStore,
  platform: PlatformAssetsClient,
  caller: ModelGatewayCaller,
  scope: RegistrationScope,
  artifact: ModelGenerationArtifact,
): Promise<GeneratedRegistration> {
  const existingLink = await store.versionLinkByPlatformId(
    artifact.platformVersionId,
    scope.workspaceId,
    scope.ownerNamespace,
  )
  if (existingLink) {
    const asset = await store.assetById(existingLink.assetId, scope.workspaceId, scope.ownerNamespace)
    return existingRegistration(asset, existingLink, artifact.index, scope.projectId)
  }
  const assetId = `ast_${randomUUID()}`
  const linkId = `alv_${randomUUID()}`
  const holderId = assetLibraryHolderId(assetId)
  await platform.acquireHold(caller, artifact.platformVersionId, holderId)
  let result: Awaited<ReturnType<AssetStore['registerGeneratedArtifact']>>
  try {
    result = await store.registerGeneratedArtifact(registrationInput(scope, artifact, assetId, linkId))
  } catch (error) {
    await platform.releaseHold(caller, artifact.platformVersionId, holderId).catch(() => undefined)
    const raced = await racedRegistration(store, scope, artifact)
    if (raced) return raced
    throw error
  }
  if (!result.created) {
    await platform.releaseHold(caller, artifact.platformVersionId, holderId).catch(() => undefined)
  }
  return {
    index: artifact.index,
    assetId: result.asset.id,
    assetName: result.asset.name,
    version: versionView(result.link),
  }
}

export async function registerGeneratedArtifacts(
  store: AssetStore,
  platform: PlatformAssetsClient,
  caller: ModelGatewayCaller,
  scope: RegistrationScope,
  output: ModelGenerationOutput,
): Promise<GeneratedRegistration[]> {
  const registered: GeneratedRegistration[] = []
  for (const artifact of output.artifacts) {
    registered.push(await registerArtifact(store, platform, caller, scope, artifact))
  }
  return registered
}
