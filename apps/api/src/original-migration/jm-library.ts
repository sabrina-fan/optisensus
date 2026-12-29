import { parseCreateUploadBody } from '../jm/policy.ts'
import { randomUUID } from 'node:crypto'
import { type JmMediaRole, type JmTaskRecord, libraryMediaHolderId, taskMediaHolderId } from '../jm/types.ts'
import { uploadMediaVersion } from '../imports-upload.ts'
import { type AdapterContext, type AdapterMapping, type AdapterResult } from './adapter-types.ts'
import {
  manifestFile,
  metrics,
  preservedResult,
  referenceDigest,
  safeErrorCode,
  target,
} from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import { type CatalogFile } from './catalog-types.ts'
import { importedLibraryId, referencedLibraryId, needsProjectMapping } from './jm-project-target.ts'
import { mediaTypeForExtension, roleOf, jmScope } from './jm-ids.ts'
import { ownerNamespaceFor, type MigrationTarget } from './types.ts'
import { dateOr, deterministicId, isRecord, sha256, text } from './util.ts'
import { type TaskSnapshot, type JsonObject, jsonObject, resolveUnitFile } from './jm-snapshots.ts'

function mediaCaller(context: AdapterContext) {
  return { ownerNamespace: ownerNamespaceFor(context.scope, 'jm'), actorId: context.scope.userId }
}

async function libraryMedia(
  store: NonNullable<AdapterContext['deps']['jm']>,
  libraryId: string,
  libraryScope: ReturnType<typeof jmScope>,
) {
  const media = []
  for (const role of ['person', 'voice'] as const) {
    const asset = await store.assetFor(libraryId, role, libraryScope)
    if (asset === null) continue
    media.push({
      compensationOutboxId: `obx_${randomUUID()}`,
      role,
      platformVersionId: asset.platformVersionId,
      fileName: asset.fileName,
      contentType: asset.contentType,
      byteSize: asset.byteSize,
      sha256: asset.sha256,
      releaseOutboxId: `obx_${randomUUID()}`,
    })
  }

  return media
}

export async function mapLibraryToTask(
  context: AdapterContext,
  snapshot: TaskSnapshot,
  task: JmTaskRecord,
  preserveExisting: boolean,
): Promise<boolean> {
  const store = context.deps.jm
  const sourceLibraryId = snapshot.data.library_id
  if (store === undefined || typeof sourceLibraryId !== 'string') return false

  const libraryScope = jmScope(context)
  const taskScope = { ...libraryScope, projectId: task.projectId }
  const libraryId = await referencedLibraryId(context, sourceLibraryId)
  if (!libraryId) return false
  const library = await store.libraryById(libraryId, libraryScope)
  if (library === null) return false

  const media = await libraryMedia(store, libraryId, libraryScope)
  if (media.length === 0) return false
  const materialRevision = sha256(
    JSON.stringify(media.map((item) => ({ role: item.role, sha256: item.sha256 }))),
  ).slice(0, 16)
  const currentMedia = await store.taskMediaFor(task.id, taskScope)
  const alreadyApplied =
    task.libraryId === libraryId &&
    task.materialRevision === materialRevision &&
    media.every((item) =>
      currentMedia.some(
        (row) =>
          row.role === item.role &&
          row.platformVersionId === item.platformVersionId &&
          row.sha256 === item.sha256,
      ),
    )
  if (preserveExisting) return alreadyApplied
  await reconcileTaskMediaOutbox(context, task.id, currentMedia)
  if (alreadyApplied) return true
  await store.applyLibraryToTask({
    taskId: task.id,
    expectedTaskVersion: task.version,
    acquireHold: (versionId, holderId) =>
      context.deps.platform.acquireHold(mediaCaller(context), versionId, holderId),
    libraryId,
    libraryName: library.name,
    libraryRevision: library.assetRevision,
    materialRevision,
    media,
    scope: taskScope,
    now: context.now,
  })
  return true
}

async function reconcileTaskMediaOutbox(
  context: AdapterContext,
  taskId: string,
  currentMedia: readonly { role: JmMediaRole; platformVersionId: string }[],
): Promise<void> {
  const store = context.deps.jm
  if (store === undefined) return

  const pending = await store.pendingOutbox(jmScope(context))
  const roles = new Map([
    [taskMediaHolderId(taskId, 'person'), 'person' as const],
    [taskMediaHolderId(taskId, 'voice'), 'voice' as const],
  ])
  const caller = mediaCaller(context)
  for (const entry of pending) {
    const role = roles.get(entry.holderId)
    if (role === undefined) continue
    const owner = `original-migration:${taskId}`
    const claimed = await store.claimOutboxLease(
      entry.id,
      owner,
      context.now,
      new Date(context.now.getTime() + 30_000),
    )
    if (claimed === null) continue
    const fence = { owner, token: claimed.leaseToken }
    try {
      const referenced = currentMedia.some(
        (media) => media.role === role && media.platformVersionId === entry.platformVersionId,
      )
      if (!referenced) {
        await context.deps.platform.releaseHold(caller, entry.platformVersionId, entry.holderId)
      }
      const done = await store.markOutboxDone(entry.id, context.now, { fence })
      if (!done) {
        await store
          .releaseOutboxLease(entry.id, owner, context.now, claimed.leaseToken)
          .catch(() => undefined)
      }
    } catch (error) {
      await store.releaseOutboxLease(entry.id, owner, context.now, claimed.leaseToken).catch(() => undefined)
      throw error
    }
  }
}

async function ensureLibrary(context: AdapterContext, sourceLibraryId: string, data: JsonObject) {
  const store = context.deps.jm
  if (store === undefined) throw new Error('JM_STORE_UNAVAILABLE')
  const scope = jmScope(context)
  const id = importedLibraryId(context, sourceLibraryId, manifestFile(context.unit))
  const existing = await store.libraryById(id, scope)
  if (existing !== null) return { library: existing, created: false }
  const library = await store.createLibrary({
    id,
    scope,
    name: text(data.name, sourceLibraryId),
    purpose: 'narration',
    authorization: { allowedProjects: 'all', externalTransmission: false, validUntil: null },
    createdByUserId: context.scope.userId,
    now: dateOr(data.created, context.now),
  })
  return { library, created: true }
}

function libraryUpload(file: CatalogFile, role: JmMediaRole, contentType: string) {
  const parsed = parseCreateUploadBody({ role, fileName: file.name, contentType, byteSize: file.bytes })
  if (!parsed.ok) throw new Error('JM_LIBRARY_ASSET_INVALID')
  return parsed.value
}

async function mapLibraryAsset(input: {
  context: AdapterContext
  libraryId: string
  role: JmMediaRole
  file: CatalogFile
}): Promise<'created' | 'reused'> {
  const { context, libraryId, role, file } = input
  const store = context.deps.jm
  if (store === undefined) throw new Error('JM_STORE_UNAVAILABLE')
  const scope = jmScope(context)
  const digest = file.digest
  const existingAsset = await store.assetFor(libraryId, role, scope)
  if (existingAsset?.sha256 === digest) return 'reused'
  if (existingAsset && needsProjectMapping(context)) throw new Error('JM_LIBRARY_ASSET_CONFLICT')
  const contentType = mediaTypeForExtension(file.extension)
  const { fileName } = libraryUpload(file, role, contentType)
  const bytes = await readVerifiedSourceFile(file)
  const uploadId = deterministicId('jmu', sha256(`${libraryId}:${role}:${digest}`), 24)
  const existingUpload = await store.uploadById(uploadId, libraryId, scope)
  const upload =
    existingUpload ??
    (await store.createUpload({
      id: uploadId,
      libraryId,
      role,
      fileName,
      contentType,
      byteSize: bytes.byteLength,
      scope,
      createdByUserId: context.scope.userId,
      now: context.now,
    }))
  if (upload.status === 'registered') throw new Error('JM_UPLOAD_REGISTERED_WITHOUT_ASSET')
  const caller = mediaCaller(context)
  const uploaded = await uploadMediaVersion(
    context.deps.platform,
    caller,
    { name: fileName, mimeType: contentType, bytes: bytes.byteLength, sha256: digest, data: bytes },
    context.deps.platform.uploadPart,
    { retentionClass: 'original' },
  )
  const holderId = libraryMediaHolderId(libraryId, role)
  await context.deps.platform.acquireHold(caller, uploaded.platformVersionId, holderId)
  await store.completeLibraryAsset({
    uploadId,
    libraryId,
    role,
    fileName,
    contentType,
    byteSize: bytes.byteLength,
    sha256: digest,
    platformVersionId: uploaded.platformVersionId,
    assetId: deterministicId('jma', sha256(`${libraryId}:${role}:${digest}`), 24),
    releaseOutboxId: deterministicId('obx', sha256(`${libraryId}:${role}:${digest}:release`), 24),
    scope,
    now: context.now,
  })
  return 'created'
}

async function mapAssets(context: AdapterContext, libraryId: string, assets: JsonObject, unmapped: string[]) {
  const mappings: AdapterMapping[] = []
  const missing: string[] = []
  const matchedFiles = new Set<string>()
  for (const [key, value] of Object.entries(assets)) {
    const role = roleOf(key)
    if (role === null || typeof value !== 'string' || value.length === 0) continue
    const assetFile = resolveUnitFile(context.unit.files, value)
    if (assetFile === null) {
      missing.push(referenceDigest(value))
      continue
    }
    try {
      const status = await mapLibraryAsset({
        context,
        libraryId: libraryId,
        role,
        file: assetFile,
      })

      matchedFiles.add(assetFile.sourceKey)
      mappings.push({
        sourceKey: assetFile.sourceKey,
        targetKind: 'jm_library_asset',
        targetId: `${libraryId}:${role}`,
        status,
        reasonCodes: ['JM_LIBRARY_MEDIA_MAPPED'],
      })
    } catch (error) {
      unmapped.push(`library_asset_${safeErrorCode(error)}`)
    }
  }

  return { mappings, missing, matchedFiles }
}

function libraryOutcomes(
  context: AdapterContext,
  file: CatalogFile,
  libraryId: string,
  matchedFiles: Set<string>,
) {
  return context.unit.files.map((entry) => {
    if (entry.sourceKey === file.sourceKey) {
      return {
        sourceKey: entry.sourceKey,
        disposition: 'mapped' as const,
        reasonCodes: ['JM_LIBRARY_MAPPED'],
        targetKind: 'jm_library',
        targetId: libraryId,
      }
    }
    if (matchedFiles.has(entry.sourceKey)) {
      return {
        sourceKey: entry.sourceKey,
        disposition: 'mapped' as const,
        reasonCodes: ['JM_LIBRARY_MEDIA_MAPPED'],
      }
    }
    return {
      sourceKey: entry.sourceKey,
      disposition: 'raw_preserved' as const,
      reasonCodes: ['ORIGINAL_PRESERVED'],
    }
  })
}

export async function runJmLibraryAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  const data = jsonObject(await readVerifiedSourceFile(file))
  if (data === null)
    return preservedResult({
      unit: context.unit,
      reasonCodes: ['JM_LIBRARY_UNPARSEABLE', 'ORIGINAL_RETAINED'],
    })
  const sourceLibraryId = text(data.id, file.sourceKey)
  const assets = isRecord(data.assets) ? data.assets : {}
  const unmapped: string[] = []
  for (const key of Object.keys(data)) {
    if (!['id', 'name', 'created', 'assets'].includes(key)) unmapped.push(`library.${key}`)
  }
  for (const key of Object.keys(assets)) if (roleOf(key) === null) unmapped.push(`library.assets.${key}`)
  let libraryResult: Awaited<ReturnType<typeof ensureLibrary>>
  try {
    libraryResult = await ensureLibrary(context, sourceLibraryId, data)
  } catch (error) {
    return preservedResult({
      unit: context.unit,
      unmappedFields: unmapped,
      reasonCodes: [safeErrorCode(error), 'ORIGINAL_RETAINED'],
    })
  }
  const mappings: AdapterMapping[] = [
    {
      sourceKey: file.sourceKey,
      targetKind: 'jm_library',
      targetId: libraryResult.library.id,
      status: libraryResult.created ? 'created' : 'reused',
      reasonCodes: ['JM_LIBRARY_MAPPED'],
    },
  ]
  const targets: MigrationTarget[] = [
    target('jm_library', libraryResult.library.id, libraryResult.created ? 'created' : 'reused', 'removed'),
  ]

  const media = await mapAssets(context, libraryResult.library.id, assets, unmapped)
  const { missing, matchedFiles } = media
  const fileOutcomes = libraryOutcomes(context, file, libraryResult.library.id, matchedFiles)
  mappings.push(...media.mappings)
  return {
    status: 'mapped',
    metrics: metrics([
      ['libraries', 1],
      ['library_assets', media.mappings.length],
      ['missing_assets', missing.length],
    ]),
    targets,
    mappings,
    fileOutcomes,
    missingReferenceDigests: [...new Set(missing)].sort(),
    unmappedFields: [...new Set(unmapped)].sort(),
    reasonCodes: ['JM_LIBRARY_MAPPED', 'ORIGINAL_PRESERVED'],
    originalPreserved: true,
  }
}
