import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { AssetStore } from './asset-store.ts'
import type { ImportNewAssetInput } from './asset-store-import.ts'
import type { CanvasStore } from './canvas-store.ts'
import {
  CanvasError,
  diffCanvasNodeResources,
  parseCanvasDocument,
  type CanvasDocument,
  type CanvasNode,
  type CanvasProject,
} from './canvas/index.ts'
import { newReceiptId, type PersonalAssetOperations } from './personal-assets/common.ts'
import { PersonalAssetError } from './personal-assets/errors.ts'
import { addPersonalReference } from './personal-assets/service-references.ts'
import {
  acquirePersonalHold,
  drainPersonalOutbox,
  fetchPersonalVersionBytes,
  uploadPersonalBytes,
} from './personal-assets/storage.ts'
import type { PersonalAssetStore } from './personal-assets/store.ts'
import type { PersonalAssetKind, PersonalAssetRecord, PersonalAssetScope } from './personal-assets/types.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'

export type CanvasPersonalImport = { nodeId: string; entryId: string; requestId: string }

type CanvasPersonalScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  userId: string
}

type ImportSpec = {
  declaration: CanvasPersonalImport
  node: CanvasNode
  entry: PersonalAssetRecord
  bytes?: Buffer
}

type ReservedAsset = {
  asset: ImportNewAssetInput
  holderId: string
  platformVersionId: string
}

type ReservedReference = {
  entryId: string
  referenceId: string
  holderId: string
  assetVersionId: string | null
}

type RollbackState = {
  assets: ReservedAsset[]
  references: ReservedReference[]
}

export type SaveCanvasDocumentWithPersonalAssetsInput = {
  scope: CanvasPersonalScope
  canvasId: string
  expectedVersion: number
  document: unknown
  imports?: readonly CanvasPersonalImport[] | undefined
  store: CanvasStore
  assetStore: AssetStore
  personalStore: PersonalAssetStore
  platform: PlatformAssetsClient
  caller: PlatformCaller
  now?: (() => Date) | undefined
}

type AssetBinding = {
  assetId: string
  versionLinkId: string
  referenceId: string
  versionId: string
}

const importTypes = new Set<PersonalAssetKind>(['text', 'image', 'video', 'audio'])

function invalidImport(message = '个人素材插入请求不合法'): never {
  throw new CanvasError('INVALID_CANVAS_INPUT', message)
}

function personalScope(input: { scope: CanvasPersonalScope }): PersonalAssetScope {
  return {
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: 'ic',
    userId: input.scope.userId,
  }
}

function personalOps(input: SaveCanvasDocumentWithPersonalAssetsInput): PersonalAssetOperations {
  return {
    platform: input.platform,
    caller: input.caller,
    store: input.personalStore,
    scope: personalScope(input),
  }
}

function extensionOf(fileName: string, contentType: string): string {
  const dot = fileName.lastIndexOf('.')
  const raw = dot >= 0 ? fileName.slice(dot + 1) : ''
  if (/^[A-Za-z0-9]{1,16}$/u.test(raw)) return raw.toLowerCase()
  const subtype = contentType.split('/')[1]?.split(';')[0]?.trim().toLowerCase() ?? ''
  return /^[a-z0-9]{1,16}$/u.test(subtype) ? subtype : 'bin'
}

function validateImportNodes(
  current: CanvasProject,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
  requireNewImports: boolean,
): void {
  const currentIds = new Set(current.document.nodes.map((node) => node.id))
  const existingPersonalMediaKeys = new Set(
    current.document.nodes.flatMap((node) => {
      const storageKey = node.metadata.storageKey
      return typeof storageKey === 'string' && storageKey.startsWith('canvas-personal:') ? [storageKey] : []
    }),
  )
  const importIds = new Set(imports.map((item) => item.nodeId))
  for (const item of imports) {
    const node = document.nodes.find((candidate) => candidate.id === item.nodeId)
    if (
      !node ||
      (requireNewImports && currentIds.has(item.nodeId)) ||
      !importTypes.has(node.type as PersonalAssetKind)
    ) {
      invalidImport()
    }
    if (Object.keys(node.metadata).length !== 0) invalidImport('导入节点元数据必须由服务端生成')
    const storageKey = `canvas-personal:${item.requestId}`
    if (document.media.some((media) => media.storageKey === storageKey)) invalidImport()
  }
  for (const node of document.nodes) {
    if (currentIds.has(node.id) || importIds.has(node.id)) continue
    const marker = node.metadata.importRequestId
    const storageKey = node.metadata.storageKey
    if (
      marker !== undefined ||
      (typeof storageKey === 'string' &&
        storageKey.startsWith('canvas-personal:') &&
        !existingPersonalMediaKeys.has(storageKey))
    ) {
      invalidImport('未声明的节点不得伪造个人素材导入信息')
    }
  }
}

async function prepareSpecs(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
): Promise<ImportSpec[]> {
  const scope = personalScope(input)
  const specs: ImportSpec[] = []
  for (const declaration of imports) {
    const node = document.nodes.find((candidate) => candidate.id === declaration.nodeId)!
    const entry = await input.personalStore.entry(scope, declaration.entryId)
    if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
    if (entry.kind !== node.type) throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
    if (entry.kind !== 'text' && (!entry.file || !entry.assetVersionId)) {
      throw new PersonalAssetError('PERSONAL_ASSET_VERSION_UNAVAILABLE')
    }
    const bytes =
      entry.kind === 'text'
        ? undefined
        : await fetchPersonalVersionBytes(input.platform, input.caller, entry.file!)
    specs.push({ declaration, node, entry, ...(bytes === undefined ? {} : { bytes }) })
  }
  return specs
}

function importedMetadata(spec: ImportSpec, assetReference?: AssetBinding): CanvasNode['metadata'] {
  if (spec.entry.kind === 'text') {
    return {
      content: spec.entry.content ?? '',
      importRequestId: spec.declaration.requestId,
    }
  }
  const file = spec.entry.file!
  return {
    storageKey: `canvas-personal:${spec.declaration.requestId}`,
    mimeType: file.contentType,
    bytes: file.byteSize,
    sha256: file.sha256,
    ...(file.width === null ? {} : { width: file.width }),
    ...(file.height === null ? {} : { height: file.height }),
    ...(file.durationMs === null ? {} : { durationMs: file.durationMs }),
    ...(assetReference === undefined ? {} : { assetReference }),
    importRequestId: spec.declaration.requestId,
  }
}

function finalDocument(inputDocument: CanvasDocument, specs: readonly ImportSpec[]): CanvasDocument {
  const byId = new Map(specs.map((spec) => [spec.declaration.nodeId, spec]))
  const media = [...inputDocument.media]
  const nodes = inputDocument.nodes.map((node) => {
    const spec = byId.get(node.id)
    if (!spec) return node
    const metadata = spec.node.metadata
    return { ...node, metadata }
  })
  for (const spec of specs) {
    if (spec.entry.kind === 'text') continue
    const file = spec.entry.file!
    media.push({
      storageKey: `canvas-personal:${spec.declaration.requestId}`,
      path: `files/${spec.declaration.requestId}.${extensionOf(file.fileName, file.contentType)}`,
      mimeType: file.contentType,
      bytes: file.byteSize,
      sha256: file.sha256,
    })
  }
  return { ...inputDocument, nodes, media }
}

function currentSupportsReplay(
  current: CanvasProject,
  inputDocument: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
): boolean {
  if (current.version < 1 || current.document.nodes.length !== inputDocument.nodes.length) return false
  const byNodeId = new Map(imports.map((item) => [item.nodeId, item]))
  const importMediaKeys = new Set<string>()
  const seenImports = new Set<string>()
  for (const [index, incoming] of inputDocument.nodes.entries()) {
    const stored = current.document.nodes[index]
    if (!stored || stored.id !== incoming.id) return false
    const declaration = byNodeId.get(incoming.id)
    if (!declaration) {
      if (!isDeepStrictEqual(stored, incoming)) return false
      continue
    }
    seenImports.add(incoming.id)
    if (Object.keys(incoming.metadata).length !== 0) return false
    if (stored.metadata.importRequestId !== declaration.requestId) return false
    if (stored.type !== incoming.type) return false
    const { metadata: _incomingMetadata, ...incomingShape } = incoming
    const { metadata: _storedMetadata, ...storedShape } = stored
    if (!isDeepStrictEqual(storedShape, incomingShape)) return false
    if (stored.type === 'text') {
      if (typeof stored.metadata.content !== 'string') return false
    } else {
      const key = stored.metadata.storageKey
      if (typeof key !== 'string' || !key.startsWith('canvas-personal:')) return false
      const reference = stored.metadata.assetReference
      if (!reference || typeof reference !== 'object' || Array.isArray(reference)) return false
      if (
        typeof reference.assetId !== 'string' ||
        typeof reference.referenceId !== 'string' ||
        typeof reference.versionLinkId !== 'string' ||
        typeof reference.versionId !== 'string'
      )
        return false
      importMediaKeys.add(key)
    }
  }
  if (seenImports.size !== imports.length) return false
  if (!isDeepStrictEqual(current.document.edges, inputDocument.edges)) return false
  const storedMedia = current.document.media.filter((media) => !importMediaKeys.has(media.storageKey))
  if (!isDeepStrictEqual(storedMedia, inputDocument.media)) return false
  if (importMediaKeys.size !== current.document.media.length - inputDocument.media.length) return false
  const currentRest = {
    viewport: current.document.viewport,
    backgroundMode: current.document.backgroundMode,
    showImageInfo: current.document.showImageInfo,
    chatSessions: current.document.chatSessions,
    activeChatId: current.document.activeChatId,
    agentConfig: current.document.agentConfig,
    autoTitlePending: current.document.autoTitlePending,
    sidePanel: current.document.sidePanel,
    agentPanel: current.document.agentPanel,
  }
  const inputRest = {
    viewport: inputDocument.viewport,
    backgroundMode: inputDocument.backgroundMode,
    showImageInfo: inputDocument.showImageInfo,
    chatSessions: inputDocument.chatSessions,
    activeChatId: inputDocument.activeChatId,
    agentConfig: inputDocument.agentConfig,
    autoTitlePending: inputDocument.autoTitlePending,
    sidePanel: inputDocument.sidePanel,
    agentPanel: inputDocument.agentPanel,
  }
  return isDeepStrictEqual(currentRest, inputRest)
}

async function rollbackReserved(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  state: RollbackState,
): Promise<void> {
  for (const reference of [...state.references].reverse()) {
    try {
      const scope = personalScope(input)
      await input.personalStore.releaseReference({
        scope,
        entryId: reference.entryId,
        referenceId: reference.referenceId,
        now: (input.now ?? (() => new Date()))(),
        receiptId: newReceiptId(),
      })
      await drainPersonalOutbox(input.platform, input.caller, input.personalStore, scope)
      await input.personalStore.deleteReference({ scope, referenceId: reference.referenceId })
    } catch {
      // 补偿失败不覆盖原始保存失败，未释放的 outbox 留给既有对账重试。
    }
  }
  for (const reserved of [...state.assets].reverse()) {
    const release = {
      id: `out_${randomUUID()}`,
      platformVersionId: reserved.platformVersionId,
      holderId: reserved.holderId,
    }
    try {
      await input.assetStore.deleteImportedAssets({
        workspaceId: input.scope.workspaceId,
        ownerNamespace: input.scope.ownerNamespace,
        assetIds: [reserved.asset.assetId],
        linkIds: [reserved.asset.linkId],
        referenceIds: [reserved.asset.references[0]!.referenceId],
        release,
      })
      try {
        await input.platform.releaseHold(input.caller, reserved.platformVersionId, reserved.holderId)
        await input.assetStore.markOutboxDone(release.id)
      } catch {
        // deleteImportedAssets 已登记持久释放 outbox。
      }
    } catch {
      // 继续补偿其余资源并保留原始错误。
    }
  }
}

async function reserveImportedAsset(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  state: RollbackState,
  spec: ImportSpec,
): Promise<AssetBinding> {
  if (spec.entry.kind === 'text' || !spec.bytes || !spec.entry.file) throw new Error('导入媒体缺少文件')
  const uploaded = await uploadPersonalBytes(input.platform, input.caller, {
    fileName: spec.entry.file.fileName,
    contentType: spec.entry.file.contentType,
    bytes: spec.bytes,
  })
  const assetId = `ast_${randomUUID()}`
  const linkId = `alv_${randomUUID()}`
  const referenceId = `ref_${randomUUID()}`
  const holderId = `canvas-personal:${input.canvasId}:${spec.node.id}`
  const asset: ImportNewAssetInput = {
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    projectId: input.canvasId,
    assetId,
    linkId,
    name: spec.node.title,
    category: spec.entry.kind,
    purpose: 'reference',
    platformVersionId: uploaded.assetVersionId,
    platformUploadId: uploaded.platformUploadId,
    sha256: uploaded.sha256,
    byteSize: uploaded.byteSize,
    contentType: uploaded.contentType,
    fileName: uploaded.fileName,
    references: [
      {
        pendingHold: true,
        referenceId,
        holderId,
        projectId: input.canvasId,
      },
    ],
  }
  await input.assetStore.registerImportedAssets({ assets: [asset], reusedReferences: [] })
  state.assets.push({ asset, holderId, platformVersionId: uploaded.assetVersionId })
  await acquirePersonalHold(input.platform, input.caller, uploaded.assetVersionId, holderId)
  const active = await input.assetStore.activatePendingReference({
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    projectId: input.canvasId,
    assetId,
    referenceId,
  })
  if (!active || active.platformVersionId !== uploaded.assetVersionId || active.versionLinkId !== linkId) {
    throw new PersonalAssetError('PERSONAL_ASSET_STORAGE_FAILED')
  }
  return {
    assetId,
    versionLinkId: linkId,
    referenceId,
    versionId: uploaded.assetVersionId,
  }
}

async function reservePersonalReference(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  state: RollbackState,
  spec: ImportSpec,
): Promise<void> {
  const target = `canvas:${input.canvasId}:node:${spec.node.id}`
  const outcome = await addPersonalReference(
    personalOps(input),
    { entryId: spec.entry.id, target },
    (input.now ?? (() => new Date()))(),
  )
  if (!outcome.created) invalidImport('素材引用已存在但节点尚不存在')
  state.references.push({
    entryId: spec.entry.id,
    referenceId: outcome.reference.id,
    holderId: outcome.reference.holderId,
    assetVersionId: outcome.reference.assetVersionId,
  })
}

export async function cleanupCanvasResourceChanges(
  input: Omit<
    SaveCanvasDocumentWithPersonalAssetsInput,
    'expectedVersion' | 'document' | 'imports' | 'store'
  > & {
    previous: CanvasDocument
    next: CanvasDocument
  },
): Promise<void> {
  const diff = diffCanvasNodeResources(input.previous, input.next)
  for (const reference of diff.releasedAssetReferences) {
    const result = await input.assetStore.releaseReference({
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      projectId: input.canvasId,
      assetId: reference.assetId,
      referenceId: reference.referenceId,
      outboxId: `out_${randomUUID()}`,
    })
    if (result?.outbox) {
      try {
        await input.platform.releaseHold(
          input.caller,
          result.outbox.platformVersionId,
          result.outbox.holderId,
        )
        await input.assetStore.markOutboxDone(result.outbox.id)
      } catch {
        // 项目资产释放 outbox 已持久化，由既有对账流程重试。
      }
    }
  }
  const targets = diff.changedNodeIds.map((nodeId) => `canvas:${input.canvasId}:node:${nodeId}`)
  if (targets.length > 0) {
    await input.personalStore.releaseReferencesByTargets({
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: 'ic',
      targets,
      now: (input.now ?? (() => new Date()))(),
    })
    await drainPersonalOutbox(input.platform, input.caller, input.personalStore, personalScope(input))
  }
}

export async function cleanupDeletedCanvasReferences(
  input: Omit<
    SaveCanvasDocumentWithPersonalAssetsInput,
    'expectedVersion' | 'document' | 'imports' | 'store'
  > & {
    document: CanvasDocument
  },
): Promise<void> {
  const references = await input.assetStore.referencesForProject(
    input.canvasId,
    input.scope.workspaceId,
    input.scope.ownerNamespace,
  )
  for (const reference of references) {
    if (reference.state === 'released') continue
    const result = await input.assetStore.releaseReference({
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      projectId: input.canvasId,
      assetId: reference.assetId,
      referenceId: reference.id,
      outboxId: `out_${randomUUID()}`,
    })
    if (result?.outbox) {
      try {
        await input.platform.releaseHold(
          input.caller,
          result.outbox.platformVersionId,
          result.outbox.holderId,
        )
        await input.assetStore.markOutboxDone(result.outbox.id)
      } catch {
        // 释放 outbox 已持久化。
      }
    }
  }
  const targets = input.document.nodes.map((node) => `canvas:${input.canvasId}:node:${node.id}`)
  if (targets.length > 0) {
    await input.personalStore.releaseReferencesByTargets({
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: 'ic',
      targets,
      now: (input.now ?? (() => new Date()))(),
    })
    await drainPersonalOutbox(input.platform, input.caller, input.personalStore, personalScope(input))
  }
}

export async function saveCanvasDocumentWithPersonalAssets(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
): Promise<CanvasProject> {
  const inputDocument = parseCanvasDocument(input.document)
  const imports = input.imports ?? []
  const state: RollbackState = { assets: [], references: [] }
  let previous: CanvasDocument | undefined
  let replay = false
  const saved = await input.store.saveDocumentLocked(
    {
      scope: {
        workspaceId: input.scope.workspaceId,
        ownerNamespace: input.scope.ownerNamespace,
        workbench: 'ic',
      },
      projectId: input.canvasId,
      expectedVersion: input.expectedVersion,
      document: input.document,
    },
    {
      state,
      async run(locked, rollback) {
        const current = locked.current
        if (imports.length === 0) {
          validateImportNodes(current, inputDocument, imports, true)
          if (current.version !== input.expectedVersion) {
            throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
          }
          previous = current.document
          return locked.persist(inputDocument)
        }
        if (current.version === input.expectedVersion + 1) {
          validateImportNodes(current, inputDocument, imports, false)
          if (!currentSupportsReplay(current, inputDocument, imports)) {
            throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
          }
          replay = true
          return current
        }
        if (current.version !== input.expectedVersion) {
          throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
        }
        validateImportNodes(current, inputDocument, imports, true)
        previous = current.document
        const specs = await prepareSpecs(input, inputDocument, imports)
        const preparedNodes = new Map<string, CanvasNode>()
        for (const spec of specs) {
          if (spec.entry.kind === 'text') {
            preparedNodes.set(spec.node.id, { ...spec.node, metadata: importedMetadata(spec) })
            continue
          }
          const assetReference = await reserveImportedAsset(input, rollback, spec)
          preparedNodes.set(spec.node.id, {
            ...spec.node,
            metadata: importedMetadata(spec, assetReference),
          })
        }
        const document = finalDocument(
          inputDocument,
          specs.map((spec) => ({ ...spec, node: preparedNodes.get(spec.node.id) ?? spec.node })),
        )
        for (const spec of specs) await reservePersonalReference(input, rollback, spec)
        return locked.persist(document)
      },
      abort: (rollback) => rollbackReserved(input, rollback),
    },
  )
  if (!replay && previous) {
    await cleanupCanvasResourceChanges({
      scope: input.scope,
      canvasId: input.canvasId,
      previous,
      next: saved.document,
      assetStore: input.assetStore,
      personalStore: input.personalStore,
      platform: input.platform,
      caller: input.caller,
      now: input.now,
    })
  }
  return saved
}
