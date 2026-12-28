import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { BusinessTransaction } from '@optisensus/database'
import type { AssetStore } from './asset-store.ts'
import type { OutboxLeaseInput } from './asset-store-types.ts'
import type { CanvasStore } from './canvas-store.ts'
import {
  CanvasError,
  parseCanvasDocument,
  type CanvasDocument,
  type CanvasNode,
  type CanvasProject,
} from './canvas/index.ts'
import {
  canvasDocumentRelease,
  databaseErrorHasMarker,
  drainCanvasReleasesBestEffort,
  parseCanvasPersonalSnapshot,
  releaseCanvasResourcesInTransaction,
  writeCanvasPersonalReceiptsInTransaction,
  type CanvasPersonalSnapshot,
  type CanvasReleaseOutbox,
  type CanvasResourceRelease,
} from './canvas-resource-release.ts'
import { newReferenceId, referenceHolder } from './personal-assets/common.ts'
import { PersonalAssetError } from './personal-assets/errors.ts'
import {
  acquirePersonalHold,
  fetchPersonalVersionBytes,
  uploadPersonalBytes,
} from './personal-assets/storage.ts'
import type { PersonalAssetStore } from './personal-assets/store.ts'
import type {
  PersonalAssetKind,
  PersonalAssetRecord,
  PersonalAssetReferenceRecord,
  PersonalAssetScope,
  PersonalAssetUploadedFile,
} from './personal-assets/types.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'

type CanvasPersonalImport = { nodeId: string; entryId: string; requestId: string }

type CanvasPersonalScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'ic'
  userId: string
}

type ProjectBinding = {
  assetId: string
  linkId: string
  referenceId: string
  holderId: string
  upload: PersonalAssetUploadedFile
}

type ImportSpec = {
  declaration: CanvasPersonalImport
  node: CanvasNode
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

type TemporaryReleases = {
  projectOutbox: TemporaryOutbox[]
  personalOutbox: TemporaryOutbox[]
}

type PreparedImports = {
  specs: ImportSpec[]
  document: CanvasDocument
}

type SaveState = {
  releases?: CanvasResourceRelease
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

const importTypes = new Set<PersonalAssetKind>(['text', 'image', 'video', 'audio'])
const IMPORT_RELEASE_LEASE_MS = 120_000
const MAX_IMPORTS = 64

function invalidImport(message = '个人素材插入请求不合法'): never {
  throw new CanvasError('INVALID_CANVAS_INPUT', message)
}

function conflict(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
}

function personalScope(input: { scope: CanvasPersonalScope }): PersonalAssetScope {
  return {
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: 'ic',
    userId: input.scope.userId,
  }
}

function extensionOf(fileName: string, contentType: string): string {
  const dot = fileName.lastIndexOf('.')
  const raw = dot >= 0 ? fileName.slice(dot + 1) : ''
  if (/^[A-Za-z0-9]{1,16}$/u.test(raw)) return raw.toLowerCase()
  const subtype = contentType.split('/')[1]?.split(';')[0]?.trim().toLowerCase() ?? ''
  return /^[a-z0-9]{1,16}$/u.test(subtype) ? subtype : 'bin'
}

function validateImportDeclarations(value: unknown): void {
  if (!Array.isArray(value) || value.length > MAX_IMPORTS) invalidImport()
  const nodeIds = new Set<string>()
  const requestIds = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) invalidImport()
    const item = entry as Record<string, unknown>
    if (
      typeof item.nodeId !== 'string' ||
      item.nodeId.trim().length === 0 ||
      item.nodeId.length > 512 ||
      typeof item.entryId !== 'string' ||
      item.entryId.trim().length === 0 ||
      item.entryId.length > 512 ||
      typeof item.requestId !== 'string' ||
      item.requestId.trim().length === 0 ||
      item.requestId.length > 512 ||
      nodeIds.has(item.nodeId) ||
      requestIds.has(item.requestId)
    ) {
      invalidImport()
    }
    nodeIds.add(item.nodeId)
    requestIds.add(item.requestId)
  }
}

function validateImportNodes(
  current: CanvasProject,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
  requireNewImports: boolean,
): void {
  if (imports.length > MAX_IMPORTS) invalidImport()
  const currentIds = new Set(current.document.nodes.map((node) => node.id))
  const existingPersonalMediaKeys = new Set(
    current.document.nodes.flatMap((node) => {
      const storageKey = node.metadata.storageKey
      return typeof storageKey === 'string' && storageKey.startsWith('canvas-personal:') ? [storageKey] : []
    }),
  )
  const importIds = new Set<string>()
  const requestIds = new Set<string>()
  for (const item of imports) {
    if (importIds.has(item.nodeId) || requestIds.has(item.requestId)) invalidImport()
    importIds.add(item.nodeId)
    requestIds.add(item.requestId)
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

async function enqueueTemporaryOutbox(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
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

async function prepareImports(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
  temporary: TemporaryReleases,
): Promise<PreparedImports> {
  const scope = personalScope(input)
  const leaseOwner = `canvas-import:${randomUUID()}`
  const specs: ImportSpec[] = []
  for (const declaration of imports) {
    const node = document.nodes.find((candidate) => candidate.id === declaration.nodeId)!
    const entry = await input.personalStore.entry(scope, declaration.entryId)
    if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
    if (entry.kind !== node.type) throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
    if (entry.kind !== 'text' && (!entry.file || !entry.assetVersionId)) {
      throw new PersonalAssetError('PERSONAL_ASSET_VERSION_UNAVAILABLE')
    }
    if (
      entry.kind !== 'text' &&
      entry.file &&
      entry.assetVersionId &&
      entry.file.assetVersionId !== entry.assetVersionId
    ) {
      throw new PersonalAssetError('PERSONAL_ASSET_VERSION_UNAVAILABLE')
    }

    const target = `canvas:${input.canvasId}:node:${declaration.nodeId}`
    const existingReference = await input.personalStore.referenceByTarget(scope, entry.id, target)
    if (
      existingReference?.state === 'active' ||
      (existingReference !== null && existingReference.state !== 'released')
    ) {
      conflict()
    }
    const referenceId = existingReference?.id ?? newReferenceId()
    const generation = existingReference ? existingReference.generation + 1 : 1
    const personalHolderId = referenceHolder(referenceId, generation)

    if (entry.kind === 'text') {
      specs.push({
        declaration,
        node,
        entry,
        existingReference,
        referenceId,
        generation,
        personalHolderId,
      })
      continue
    }

    const file = entry.file!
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
    specs.push({
      declaration,
      node,
      entry,
      existingReference,
      referenceId,
      generation,
      personalHolderId,
      project,
    })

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
      entry.assetVersionId!,
      personalHolderId,
    )
    await acquirePersonalHold(input.platform, input.caller, upload.assetVersionId, project.holderId)
    await acquirePersonalHold(input.platform, input.caller, entry.assetVersionId!, personalHolderId)
  }

  const finalSpecs = specs.map((spec) => {
    if (spec.entry.kind === 'text') {
      return {
        ...spec,
        node: {
          ...spec.node,
          metadata: {
            content: spec.entry.content ?? '',
            importRequestId: spec.declaration.requestId,
          },
        },
      }
    }
    const project = spec.project!
    const file = spec.entry.file!
    return {
      ...spec,
      node: {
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
      },
    }
  })
  return { specs: finalSpecs, document: finalDocument(document, finalSpecs) }
}

function finalDocument(inputDocument: CanvasDocument, specs: readonly ImportSpec[]): CanvasDocument {
  const byId = new Map(specs.map((spec) => [spec.declaration.nodeId, spec]))
  const media = [...inputDocument.media]
  const nodes = inputDocument.nodes.map((node) => {
    const spec = byId.get(node.id)
    return spec ? { ...node, metadata: spec.node.metadata } : node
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
      if (key !== `canvas-personal:${declaration.requestId}`) return false
      const reference = stored.metadata.assetReference
      if (!reference || typeof reference !== 'object' || Array.isArray(reference)) return false
      if (
        typeof reference.assetId !== 'string' ||
        typeof reference.referenceId !== 'string' ||
        typeof reference.versionLinkId !== 'string' ||
        typeof reference.versionId !== 'string'
      ) {
        return false
      }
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

async function bindImportsInTransaction(
  transaction: Pick<BusinessTransaction, '$queryRaw'>,
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  document: CanvasDocument,
  specs: readonly ImportSpec[],
  now: Date,
): Promise<CanvasPersonalSnapshot> {
  const payload = {
    canvasId: input.canvasId,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: 'ic',
    userId: input.scope.userId,
    expectedVersion: input.expectedVersion,
    now: now.toISOString(),
    imports: specs.map((spec) => {
      const node = document.nodes.find((candidate) => candidate.id === spec.declaration.nodeId)
      if (!node) throw new Error('导入后的画布节点缺失')
      const storageKey = `canvas-personal:${spec.declaration.requestId}`
      const media =
        spec.entry.kind === 'text'
          ? null
          : (document.media.find((candidate) => candidate.storageKey === storageKey) ?? null)
      if (spec.entry.kind !== 'text' && (!media || !spec.entry.file || !spec.project)) {
        throw new Error('导入后的媒体登记缺失')
      }
      return {
        nodeId: spec.declaration.nodeId,
        importRequestId: spec.declaration.requestId,
        entryId: spec.entry.id,
        kind: spec.entry.kind,
        entryVersionId: spec.entry.assetVersionId,
        entryContent: spec.entry.content,
        referenceId: spec.referenceId,
        holderId: spec.personalHolderId,
        generation: spec.generation,
        existingReference: spec.existingReference
          ? {
              id: spec.existingReference.id,
              state: spec.existingReference.state,
              generation: spec.existingReference.generation,
              holderId: spec.existingReference.holderId,
              assetVersionId: spec.existingReference.assetVersionId,
            }
          : null,
        node,
        media,
        file: spec.entry.file
          ? {
              assetVersionId: spec.entry.file.assetVersionId,
              platformUploadId: spec.entry.file.platformUploadId,
              sha256: spec.entry.file.sha256,
              byteSize: spec.entry.file.byteSize,
              contentType: spec.entry.file.contentType,
              fileName: spec.entry.file.fileName,
              width: spec.entry.file.width,
              height: spec.entry.file.height,
              durationMs: spec.entry.file.durationMs,
            }
          : null,
        project: spec.project
          ? {
              projectId: input.canvasId,
              assetId: spec.project.assetId,
              linkId: spec.project.linkId,
              referenceId: spec.project.referenceId,
              holderId: spec.project.holderId,
              platformVersionId: spec.project.upload.assetVersionId,
              platformUploadId: spec.project.upload.platformUploadId,
              name: node.title,
              category: spec.entry.kind,
              purpose: 'reference',
              sha256: spec.project.upload.sha256,
              byteSize: spec.project.upload.byteSize,
              contentType: spec.project.upload.contentType,
              fileName: spec.project.upload.fileName,
            }
          : null,
      }
    }),
  }
  try {
    const [row] = await transaction.$queryRaw<{ column1: string | null }[]>`
      VALUES (business.bind_ic_canvas_imports(${JSON.stringify(payload)}::jsonb)::text)
    `
    if (typeof row?.column1 !== 'string') throw new Error('个人素材绑定未返回快照')
    const parsed = parseCanvasPersonalSnapshot(JSON.parse(row.column1))
    if (!parsed) throw new Error('个人素材绑定返回的快照无效')
    return parsed
  } catch (error) {
    if (databaseErrorHasMarker(error, 'IC011_PERSONAL_ASSET_CONFLICT')) conflict()
    throw error
  }
}

async function renewTemporaryLeases(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  temporary: TemporaryReleases,
): Promise<void> {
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

function temporaryReleasePayload(temporary: TemporaryReleases): {
  projectOutbox: CanvasReleaseOutbox[]
  personalOutbox: CanvasReleaseOutbox[]
} {
  const strip = (row: TemporaryOutbox): CanvasReleaseOutbox => ({
    outboxId: row.outboxId,
    platformVersionId: row.platformVersionId,
    holderId: row.holderId,
  })
  return {
    projectOutbox: temporary.projectOutbox.map(strip),
    personalOutbox: temporary.personalOutbox.map(strip),
  }
}

async function cleanupTemporaryImports(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  temporary: TemporaryReleases,
): Promise<void> {
  for (const row of [...temporary.projectOutbox, ...temporary.personalOutbox]) {
    await input.assetStore
      .releaseOutboxLease(row.outboxId, row.lease.owner, row.lease.token)
      .catch(() => undefined)
  }
  await drainCanvasReleasesBestEffort(
    {
      assetStore: input.assetStore,
      platform: input.platform,
      caller: input.caller,
      scope: {
        workspaceId: input.scope.workspaceId,
        ownerNamespace: input.scope.ownerNamespace,
        workbench: 'ic',
      },
    },
    temporaryReleasePayload(temporary),
  )
}

async function markTemporaryImportsDone(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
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

export async function saveCanvasDocumentWithPersonalAssets(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
): Promise<CanvasProject> {
  const inputDocument = parseCanvasDocument(input.document)
  const imports = input.imports ?? []
  validateImportDeclarations(imports)
  const clock = input.now ?? (() => new Date())
  const temporary: TemporaryReleases = { projectOutbox: [], personalOutbox: [] }
  const state: SaveState = {}
  let prepared: PreparedImports | undefined
  let skipPreparation = false
  let replay = false
  let completedWrite = false
  let cleanupStarted = false

  const cleanup = async (): Promise<void> => {
    if (cleanupStarted) return
    cleanupStarted = true
    await cleanupTemporaryImports(input, temporary)
  }

  if (imports.length > 0) {
    const current = await input.store.open({
      scope: {
        workspaceId: input.scope.workspaceId,
        ownerNamespace: input.scope.ownerNamespace,
        workbench: 'ic',
      },
      projectId: input.canvasId,
    })
    if (current.version === input.expectedVersion + 1) {
      validateImportNodes(current, inputDocument, imports, false)
      if (!currentSupportsReplay(current, inputDocument, imports)) {
        throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
      }
      skipPreparation = true
    } else if (current.version !== input.expectedVersion) {
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
    } else {
      validateImportNodes(current, inputDocument, imports, true)
    }
  }

  let saved: CanvasProject
  try {
    if (imports.length > 0 && !skipPreparation) {
      prepared = await prepareImports(input, inputDocument, imports, temporary)
      await renewTemporaryLeases(input, temporary)
    }
    saved = await input.store.saveDocumentLocked(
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
        async run(locked, saveState) {
          const current = locked.current
          const now = clock()
          const releaseScope = {
            canvasId: input.canvasId,
            workspaceId: input.scope.workspaceId,
            ownerNamespace: input.scope.ownerNamespace,
            workbench: 'ic' as const,
            now,
          }
          const receiptScope = {
            canvasId: input.canvasId,
            workspaceId: input.scope.workspaceId,
            ownerNamespace: input.scope.ownerNamespace,
            workbench: 'ic' as const,
          }

          if (imports.length === 0) {
            validateImportNodes(current, inputDocument, imports, true)
            if (current.version !== input.expectedVersion) {
              throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
            }
            const persisted = await locked.persist(inputDocument)
            const released = await locked.runInTransaction((transaction) =>
              releaseCanvasResourcesInTransaction(
                transaction,
                releaseScope,
                canvasDocumentRelease(input.canvasId, current.document, persisted.document),
              ),
            )
            await locked.runInTransaction((transaction) =>
              writeCanvasPersonalReceiptsInTransaction(
                transaction,
                receiptScope,
                released.personalUsers,
                now,
              ),
            )
            saveState.releases = released
            return persisted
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
          if (!prepared) throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
          const activePrepared = prepared

          const persisted = await locked.persist(activePrepared.document)
          const released = await locked.runInTransaction((transaction) =>
            releaseCanvasResourcesInTransaction(
              transaction,
              releaseScope,
              canvasDocumentRelease(input.canvasId, current.document, persisted.document),
            ),
          )
          const bound = await locked.runInTransaction((transaction) =>
            bindImportsInTransaction(transaction, input, persisted.document, activePrepared.specs, now),
          )
          await locked.runInTransaction((transaction) =>
            writeCanvasPersonalReceiptsInTransaction(
              transaction,
              receiptScope,
              [...released.personalUsers, bound],
              now,
            ),
          )
          saveState.releases = released
          return persisted
        },
        async abort() {
          if (!completedWrite) await cleanup()
        },
      },
    )
    if (!replay) completedWrite = true
  } catch (error) {
    if (!completedWrite) await cleanup()
    throw error
  }

  if (replay) {
    await cleanup()
    return saved
  }

  await markTemporaryImportsDone(input, temporary)
  await drainCanvasReleasesBestEffort(
    {
      assetStore: input.assetStore,
      platform: input.platform,
      caller: input.caller,
      scope: {
        workspaceId: input.scope.workspaceId,
        ownerNamespace: input.scope.ownerNamespace,
        workbench: 'ic',
      },
    },
    state.releases,
  )
  return saved
}
