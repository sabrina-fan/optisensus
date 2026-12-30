import { prepareInline, bindInline, type InlinePlan } from './canvas-library/inline.js'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.js'
import { retainDirectorModels } from './canvas/director-models.ts'
import type { BusinessTransaction } from '@optisensus/database'
import type { CanvasStore } from './canvas-store.ts'
import { parseCanvasDocument, type CanvasDocument, type CanvasProject } from './canvas/index.ts'
import {
  validateSave,
  validateImportDeclarations,
  versionConflict,
  type CanvasPersonalImport,
} from './canvas-personal-import-validation.ts'
import {
  prepareImports,
  type ImportResources,
  type ImportSpec,
  type PreparedImports,
} from './canvas-personal-import-resources.ts'
import { compensateReservations, type CanvasReservation } from './canvas-hold-reservations.js'
import { PersonalAssetError } from './personal-assets/errors.ts'
import {
  canvasDocumentRelease,
  databaseErrorHasMarker,
  drainCanvasReleasesBestEffort,
  parseCanvasPersonalSnapshot,
  releaseCanvasResourcesInTransaction,
  writeCanvasPersonalReceiptsInTransaction,
  type CanvasPersonalSnapshot,
  type CanvasResourceRelease,
} from './canvas-resource-release.ts'

export type SaveCanvasDocumentWithPersonalAssetsInput = ImportResources & {
  expectedVersion: number
  document: unknown
  imports?: readonly CanvasPersonalImport[] | undefined
  store: CanvasStore
  reauthorize?: () => Promise<AuthorizedWorkbenchScope>
  now?: (() => Date) | undefined
}

function projectPayload(canvasId: string, spec: ImportSpec, title: string) {
  return spec.project
    ? {
        projectId: canvasId,
        assetId: spec.project.assetId,
        linkId: spec.project.linkId,
        referenceId: spec.project.referenceId,
        holderId: spec.project.holderId,
        platformVersionId: spec.project.upload.assetVersionId,
        platformUploadId: spec.project.upload.platformUploadId,
        name: title,
        category: spec.entry.kind,
        purpose: 'reference',
        sha256: spec.project.upload.sha256,
        byteSize: spec.project.upload.byteSize,
        contentType: spec.project.upload.contentType,
        fileName: spec.project.upload.fileName,
      }
    : null
}

function bindingPayload(canvasId: string, document: CanvasDocument, spec: ImportSpec) {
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
    project: projectPayload(canvasId, spec, node.title),
  }
}

function importScope(input: SaveCanvasDocumentWithPersonalAssetsInput) {
  return {
    canvasId: input.canvasId,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: 'ic',
    userId: input.scope.userId,
    expectedVersion: input.expectedVersion,
  }
}

async function verifyReplay(
  transaction: Pick<BusinessTransaction, '$queryRaw'>,
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  imports: readonly CanvasPersonalImport[],
): Promise<void> {
  const payload = {
    ...importScope(input),
    imports: imports.map(({ nodeId, entryId, requestId }) => ({
      nodeId,
      entryId,
      importRequestId: requestId,
    })),
  }
  const [row] = await transaction.$queryRaw<{ column1: boolean }[]>`
    VALUES (business.matches_ic_canvas_imports(${JSON.stringify(payload)}::jsonb))
  `
  if (row?.column1 !== true) versionConflict()
}

async function bindImportsInTransaction(
  transaction: Pick<BusinessTransaction, '$queryRaw'>,
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  document: CanvasDocument,
  prepared: PreparedImports,
  now: Date,
): Promise<CanvasPersonalSnapshot> {
  const payload = {
    ...importScope(input),
    now: now.toISOString(),
    reservations: Object.fromEntries(
      prepared.reservations.map(({ holderId, outboxId, owner, token }) => [
        holderId,
        { outboxId, owner, token },
      ]),
    ),
    imports: prepared.specs.map((spec) => bindingPayload(input.canvasId, document, spec)),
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
    if (databaseErrorHasMarker(error, 'IC011_PERSONAL_ASSET_CONFLICT')) {
      throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
    }
    throw error
  }
}

function canvasScope({ scope }: ImportResources) {
  return { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'ic' as const }
}

type SaveState = { releases?: CanvasResourceRelease; inline?: InlinePlan }

async function saveLocked(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
  document: CanvasDocument,
  prepared: PreparedImports | undefined,
  state: SaveState,
) {
  const scope = canvasScope(input)
  const imports = input.imports ?? []
  const clock = input.now ?? (() => new Date())
  return input.store.saveDocumentLocked(
    { scope, projectId: input.canvasId, expectedVersion: input.expectedVersion, document: input.document },
    {
      state,
      async run(locked, saveState) {
        const current = locked.current
        const now = clock()
        if (validateSave(current, document, imports, input.expectedVersion) === 'replay') {
          await locked.runInTransaction((transaction) => verifyReplay(transaction, input, imports))
          return current
        }
        if (imports.length > 0 && !prepared) versionConflict()
        const persisted = await locked.persist(
          retainDirectorModels(
            current.document,
            saveState.inline?.document ?? prepared?.document ?? document,
          ),
        )
        const receiptScope = { ...scope, canvasId: input.canvasId }
        saveState.releases = await locked.runInTransaction(async (transaction) => {
          const released = await releaseCanvasResourcesInTransaction(
            transaction,
            { ...receiptScope, now },
            canvasDocumentRelease(input.canvasId, current.document, persisted.document),
          )
          if (saveState.inline) await bindInline(transaction, input, saveState.inline)
          const users = [...released.personalUsers]
          if (prepared) {
            users.push(await bindImportsInTransaction(transaction, input, persisted.document, prepared, now))
          }
          await writeCanvasPersonalReceiptsInTransaction(transaction, receiptScope, users, now)
          return released
        })
        return persisted
      },
    },
  )
}

export async function saveCanvasDocumentWithPersonalAssets(
  input: SaveCanvasDocumentWithPersonalAssetsInput,
): Promise<CanvasProject> {
  const document = parseCanvasDocument(input.document)
  const imports = input.imports ?? []
  validateImportDeclarations(imports)
  const temporary: CanvasReservation[] = []
  const state: SaveState = {}
  let saved: CanvasProject
  try {
    let prepared: PreparedImports | undefined
    if (imports.length > 0 || document.nodes.some((n) => typeof n.metadata.dataUrl === 'string')) {
      const current = await input.store.open({ scope: canvasScope(input), projectId: input.canvasId })
      if (validateSave(current, document, imports, input.expectedVersion) === 'save') {
        if (imports.length) prepared = await prepareImports(input, document, imports, temporary)
        state.inline = await prepareInline(input, current, prepared?.document ?? document, temporary)
      }
    }
    saved = await saveLocked(input, document, prepared, state)
  } catch (error) {
    // 锁内事务已回滚，补偿失败仍由 outbox 对账，保留原始错误。
    await compensateReservations(input, temporary).catch(() => undefined)
    throw error
  }
  // 只有真正写入的事务才会返回释放记录。并发重放也可能已准备临时持有。
  if (!state.releases) {
    await compensateReservations(input, temporary)
    return saved
  }
  await drainCanvasReleasesBestEffort(input, state.releases)
  return saved
}
