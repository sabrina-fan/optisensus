import { randomUUID } from 'node:crypto'
import type { AssetStore } from './asset-store.ts'
import type { CanvasDocument, CanvasNode, CanvasMediaSummary } from './canvas/index.ts'
import type { CanvasPersonalImport } from './canvas-personal-import-validation.ts'
import {
  acquireReservedHold,
  reservationFor,
  reserveCanvasHold,
  type CanvasReservation,
} from './canvas-hold-reservations.js'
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
  upload: Pick<
    PersonalAssetFileRecord,
    'assetVersionId' | 'platformUploadId' | 'fileName' | 'contentType' | 'byteSize' | 'sha256'
  >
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

export type PreparedImports = {
  specs: ImportSpec[]
  document: CanvasDocument
  reservations: CanvasReservation[]
}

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

async function verifiedVersion(input: ImportResources, file: PersonalAssetFileRecord) {
  const current = await input.platform.getVersion(input.caller, file.assetVersionId)
  if (
    current.status !== 'ready' ||
    current.versionId !== file.assetVersionId ||
    current.sha256 !== file.sha256 ||
    current.byteSize !== file.byteSize ||
    current.contentType !== file.contentType
  )
    throw new PersonalAssetError('PERSONAL_ASSET_VERSION_UNAVAILABLE')
}
async function existingLink(input: ImportResources, file: PersonalAssetFileRecord) {
  const { workspaceId, ownerNamespace } = input.scope
  const link = await input.assetStore.versionLinkByPlatformId(
    file.assetVersionId,
    workspaceId,
    ownerNamespace,
  )
  if (
    !link ||
    link.platformUploadId !== file.platformUploadId ||
    link.sha256 !== file.sha256 ||
    link.byteSize !== file.byteSize ||
    link.contentType !== file.contentType
  )
    conflict()
  const asset = await input.assetStore.assetById(link.assetId, workspaceId, ownerNamespace)
  if (
    asset?.status !== 'active' ||
    (await input.assetStore.referenceFor(input.canvasId, link.assetId, workspaceId, ownerNamespace))
  )
    conflict()
  await verifiedVersion(input, file)
  return { assetId: link.assetId, linkId: link.id, upload: file }
}
async function projectVersion(
  input: ImportResources,
  entry: PersonalAssetRecord,
  file: PersonalAssetFileRecord,
) {
  if (entry.kind !== 'model' && entry.id.startsWith('cae_n')) {
    return existingLink(input, file)
  }
  const bytes = await fetchPersonalVersionBytes(input.platform, input.caller, file)
  const upload = await uploadPersonalBytes(input.platform, input.caller, {
    fileName: file.fileName,
    contentType: file.contentType,
    bytes,
  })
  return { assetId: 'ast_' + randomUUID(), linkId: 'alv_' + randomUUID(), upload }
}

async function copyMedia(
  input: ImportResources,
  spec: ImportSpec,
  file: PersonalAssetFileRecord,
  temporary: CanvasReservation[],
  leaseOwner: string,
): Promise<ImportSpec> {
  const { node, personalHolderId } = spec
  const { assetId, linkId, upload } = await projectVersion(input, spec.entry, file)
  const project: ProjectBinding = {
    assetId,
    linkId,
    referenceId: `ref_${randomUUID()}`,
    holderId: `canvas-personal:${input.canvasId}:${node.id}:${randomUUID().slice(0, 8)}`,
    upload,
  }
  const projectHold = reservationFor(leaseOwner, project.holderId, upload.assetVersionId)
  const personalHold = reservationFor(leaseOwner, personalHolderId, file.assetVersionId)
  // 两个候选持有者都须先登记。若数据库应答丢失，仍可用精确 ID 回收。
  const holds = [projectHold, personalHold]
  temporary.push(...holds)
  for (const hold of holds) await reserveCanvasHold(input, hold)
  for (const hold of holds) {
    await acquireReservedHold(
      input,
      hold,
      () => acquirePersonalHold(input.platform, input.caller, hold.platformVersionId, hold.holderId),
      conflict,
    )
  }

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
  temporary: CanvasReservation[],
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
  temporary: CanvasReservation[],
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
  return {
    specs,
    reservations: temporary,
    document: { ...document, nodes: document.nodes.map((node) => byId.get(node.id) ?? node), media },
  }
}
