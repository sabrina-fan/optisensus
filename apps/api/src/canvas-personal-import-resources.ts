import { randomUUID } from 'node:crypto'
import type { AssetStore } from './asset-store.ts'
import type { OutboxLeaseInput } from './asset-store-types.ts'
import type { CanvasDocument, CanvasNode, CanvasMediaSummary } from './canvas/index.ts'
import type { CanvasPersonalImport } from './canvas-personal-import-validation.ts'
import { drainCanvasReleasesBestEffort, type CanvasReleaseOutbox } from './canvas-resource-release.ts'
import { newReferenceId, referenceHolder } from './personal-assets/common.ts'
import { PersonalAssetError } from './personal-assets/errors.ts'
import {
  acquirePersonalHold,
  fetchPersonalVersionBytes,
  uploadPersonalBytes,
} from './personal-assets/storage.ts'
import type { PersonalAssetStore } from './personal-assets/store.ts'
import type {
  PersonalAssetFileRecord,
  PersonalAssetRecord,
  PersonalAssetReferenceRecord,
  PersonalAssetScope,
  PersonalAssetUploadedFile,
} from './personal-assets/types.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'

export type ImportResources = {
  scope: PersonalAssetScope
  canvasId: string
  assetStore: AssetStore
  personalStore: PersonalAssetStore
  platform: PlatformAssetsClient
  caller: PlatformCaller
}

type ProjectBinding = {
  assetId: string
  linkId: string
  referenceId: string
  holderId: string
  upload: PersonalAssetUploadedFile
}

export type ImportSpec = {
  declaration: CanvasPersonalImport
  node: CanvasNode
  media?: CanvasMediaSummary
  entry: PersonalAssetRecord
  existingReference: PersonalAssetReferenceRecord | null
  referenceId: string
  generation: number
  personalHolderId: string
  project?: ProjectBinding
}

type TemporaryOutbox = CanvasReleaseOutbox & {
  lease: OutboxLeaseInput
}

export type TemporaryReleases = {
  projectOutbox: TemporaryOutbox[]
  personalOutbox: TemporaryOutbox[]
}

export type PreparedImports = {
  specs: ImportSpec[]
  document: CanvasDocument
}

const IMPORT_RELEASE_LEASE_MS = 120_000

function conflict(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
}

function extensionOf(fileName: string, contentType: string): string {
  const dot = fileName.lastIndexOf('.')
  const raw = dot >= 0 ? fileName.slice(dot + 1) : ''
  if (/^[A-Za-z0-9]{1,16}$/u.test(raw)) return raw.toLowerCase()
  const subtype = contentType.split('/')[1]?.split(';')[0]?.trim().toLowerCase() ?? ''
  return /^[a-z0-9]{1,16}$/u.test(subtype) ? subtype : 'bin'
}

async function enqueueTemporaryOutbox(
  input: ImportResources,
  target: TemporaryOutbox[],
  leaseOwner: string,
  platformVersionId: string,
  holderId: string,
): Promise<void> {
  const row: TemporaryOutbox = {
    outboxId: `out_${randomUUID()}`,
    platformVersionId,
    holderId,
    lease: {
      owner: leaseOwner,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + IMPORT_RELEASE_LEASE_MS),
    },
  }
  // 先进入内存列表，即使数据库写入响应丢失也能按精确 ID 清理。
  target.push(row)
  await input.assetStore.enqueueReleaseOutbox(
    {
      id: row.outboxId,
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      platformVersionId,
      holderId,
      operation: 'release',
    },
    row.lease,
  )
}

function mediaNode(spec: ImportSpec, file: PersonalAssetFileRecord, project: ProjectBinding): CanvasNode {
  return {
    ...spec.node,
    metadata: {
      storageKey: `canvas-personal:${spec.declaration.requestId}`,
      mimeType: file.contentType,
      bytes: file.byteSize,
      sha256: file.sha256,
      ...(file.width === null ? {} : { width: file.width }),
      ...(file.height === null ? {} : { height: file.height }),
      ...(file.durationMs === null ? {} : { durationMs: file.durationMs }),
      assetReference: {
        assetId: project.assetId,
        versionLinkId: project.linkId,
        referenceId: project.referenceId,
        versionId: project.upload.assetVersionId,
      },
      importRequestId: spec.declaration.requestId,
    },
  }
}

async function copyMedia(
  input: ImportResources,
  spec: ImportSpec,
  file: PersonalAssetFileRecord,
  temporary: TemporaryReleases,
  leaseOwner: string,
): Promise<ImportSpec> {
  const { node, personalHolderId } = spec
  const bytes = await fetchPersonalVersionBytes(input.platform, input.caller, file)
  const upload = await uploadPersonalBytes(input.platform, input.caller, {
    fileName: file.fileName,
    contentType: file.contentType,
    bytes,
  })
  const project: ProjectBinding = {
    assetId: `ast_${randomUUID()}`,
    linkId: `alv_${randomUUID()}`,
    referenceId: `ref_${randomUUID()}`,
    holderId: `canvas-personal:${input.canvasId}:${node.id}:${randomUUID().slice(0, 8)}`,
    upload,
  }
  await enqueueTemporaryOutbox(
    input,
    temporary.projectOutbox,
    leaseOwner,
    upload.assetVersionId,
    project.holderId,
  )
  await enqueueTemporaryOutbox(
    input,
    temporary.personalOutbox,
    leaseOwner,
    file.assetVersionId,
    personalHolderId,
  )
  await acquirePersonalHold(input.platform, input.caller, upload.assetVersionId, project.holderId)
  await acquirePersonalHold(input.platform, input.caller, file.assetVersionId, personalHolderId)

  return {
    ...spec,
    project,
    node: mediaNode(spec, file, project),
    media: {
      storageKey: `canvas-personal:${spec.declaration.requestId}`,
      path: `files/${spec.declaration.requestId}.${extensionOf(file.fileName, file.contentType)}`,
      mimeType: file.contentType,
      bytes: file.byteSize,
      sha256: file.sha256,
    },
  }
}

function mediaFile(entry: PersonalAssetRecord): PersonalAssetFileRecord | null {
  if (entry.kind === 'text') return null
  if (!entry.file || !entry.assetVersionId || entry.file.assetVersionId !== entry.assetVersionId) {
    throw new PersonalAssetError('PERSONAL_ASSET_VERSION_UNAVAILABLE')
  }
  return entry.file
}

async function prepareOne(
  input: ImportResources,
  declaration: CanvasPersonalImport,
  node: CanvasNode,
  temporary: TemporaryReleases,
  leaseOwner: string,
): Promise<ImportSpec> {
  const { workspaceId, ownerNamespace, userId } = input.scope
  const scope: PersonalAssetScope = { workspaceId, ownerNamespace, userId, workbench: 'ic' }
  const entry = await input.personalStore.entry(scope, declaration.entryId)
  if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  if (entry.kind !== node.type) throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')

  const file = mediaFile(entry)
  const target = `canvas:${input.canvasId}:node:${declaration.nodeId}`
  const existingReference = await input.personalStore.referenceByTarget(scope, entry.id, target)

  if (existingReference !== null && existingReference.state !== 'released') conflict()
  const referenceId = existingReference?.id ?? newReferenceId()
  const generation = existingReference ? existingReference.generation + 1 : 1
  const personalHolderId = referenceHolder(referenceId, generation)

  const spec = { declaration, node, entry, existingReference, referenceId, generation, personalHolderId }
  if (file) return copyMedia(input, spec, file, temporary, leaseOwner)
  return {
    ...spec,
    node: { ...node, metadata: { content: entry.content ?? '', importRequestId: declaration.requestId } },
  }
}

export async function prepareImports(
  input: ImportResources,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
  temporary: TemporaryReleases,
): Promise<PreparedImports> {
  const leaseOwner = `canvas-import:${randomUUID()}`
  const specs: ImportSpec[] = []
  const byId = new Map<string, CanvasNode>()
  const media = [...document.media]
  for (const declaration of imports) {
    const node = document.nodes.find((candidate) => candidate.id === declaration.nodeId)
    if (!node) throw new Error('导入节点缺失')
    const spec = await prepareOne(input, declaration, node, temporary, leaseOwner)
    specs.push(spec)
    byId.set(node.id, spec.node)
    if (spec.media) media.push(spec.media)
  }
  await renewTemporaryLeases(input, temporary)
  return {
    specs,
    document: { ...document, nodes: document.nodes.map((node) => byId.get(node.id) ?? node), media },
  }
}

async function renewTemporaryLeases(input: ImportResources, temporary: TemporaryReleases): Promise<void> {
  for (const row of [...temporary.projectOutbox, ...temporary.personalOutbox]) {
    const now = new Date()
    const renewed = await input.assetStore.renewOutboxLease(
      row.outboxId,
      row.lease.owner,
      now,
      new Date(now.getTime() + IMPORT_RELEASE_LEASE_MS),
      row.lease.token,
    )
    if (!renewed) conflict()
  }
}

export async function cleanupTemporaryImports(
  input: ImportResources,
  temporary: TemporaryReleases,
): Promise<void> {
  for (const row of [...temporary.projectOutbox, ...temporary.personalOutbox]) {
    await input.assetStore
      .releaseOutboxLease(row.outboxId, row.lease.owner, row.lease.token)
      .catch(() => undefined)
  }

  await drainCanvasReleasesBestEffort(input, temporary)
}

export async function markTemporaryImportsDone(
  input: ImportResources,
  temporary: TemporaryReleases,
): Promise<void> {
  for (const row of [...temporary.projectOutbox, ...temporary.personalOutbox]) {
    await input.assetStore
      .markOutboxDone(row.outboxId, {
        fence: { owner: row.lease.owner, token: row.lease.token },
      })
      .catch(() => undefined)
  }
}
