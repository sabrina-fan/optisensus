import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import type { JmProjectScope } from './jm-store-types.js'
import type {
  JmCreateFinalCompositionStoreInput,
  JmFinalCompositionRecord,
  JmFinalCompositionSource,
} from './jm/composition-types.js'
import { numberValue, scopeFields, text, type Row } from './jm-store-segment-records.js'

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function sourceOf(raw: unknown): JmFinalCompositionSource {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('JM 成片来源片段损坏')
  }
  const row = raw as Row
  const hasAudio = row.hasAudio
  if (typeof hasAudio !== 'boolean') throw new Error('JM 成片来源音轨损坏')
  return {
    index: numberValue(row, 'index'),
    versionId: text(row, 'versionId'),
    versionNumber: numberValue(row, 'versionNumber'),
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    sha256: text(row, 'sha256'),
    durationSeconds: numberValue(row, 'durationSeconds'),
    width: numberValue(row, 'width'),
    height: numberValue(row, 'height'),
    fps: numberValue(row, 'fps'),
    frameCount: numberValue(row, 'frameCount'),
    hasAudio,
  }
}

function toJmFinalCompositionRecord(row: Row): JmFinalCompositionRecord {
  const rawSources = row.sourceSegments
  if (!Array.isArray(rawSources)) throw new Error('JM 成片来源片段损坏')
  const created = row.createdAt
  const updated = row.updatedAt
  if (!(created instanceof Date) || !(updated instanceof Date)) {
    throw new Error('JM 成片时间损坏')
  }
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    versionNumber: numberValue(row, 'versionNumber'),
    sourceSegments: rawSources.map(sourceOf),
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    sha256: text(row, 'sha256'),
    durationSeconds: numberValue(row, 'durationSeconds'),
    width: numberValue(row, 'width'),
    height: numberValue(row, 'height'),
    fps: numberValue(row, 'fps'),
    frameCount: numberValue(row, 'frameCount'),
    videoCodec: text(row, 'videoCodec'),
    pixelFormat: text(row, 'pixelFormat'),
    audioCodec: text(row, 'audioCodec'),
    audioChannels: numberValue(row, 'audioChannels'),
    audioSampleRate: numberValue(row, 'audioSampleRate'),
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    assetId: text(row, 'assetId'),
    assetLinkId: text(row, 'assetLinkId'),
    assetName: text(row, 'assetName'),
    archiveId: text(row, 'archiveId'),
    archiveItemId: text(row, 'archiveItemId'),
    archiveKey: text(row, 'archiveKey'),
    archiveDate: text(row, 'archiveDate'),
    archiveManifestSha256: text(row, 'archiveManifestSha256'),
    licenseProvider: text(row, 'licenseProvider'),
    licenseAuthorized: row.licenseAuthorized === true,
    watermarkErase: row.watermarkErase === true,
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: created.toISOString(),
    updatedAt: updated.toISOString(),
  }
}

async function assertCompositionFresh(
  transaction: BusinessModels,
  input: JmCreateFinalCompositionStoreInput,
): Promise<void> {
  const task = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  if (numberValue(task as Row, 'version') !== input.expectedVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  const active = await transaction.jmSegmentVersion.findMany({
    where: { taskId: input.taskId, isActive: true, ...scopeFields(input.scope) },
    orderBy: [{ segmentIndex: 'asc' }, { id: 'asc' }],
  })
  const sources = [...input.sourceSegments].sort((left, right) => left.index - right.index)
  if (active.length !== sources.length) throw new JmStoreConflictError('composition_conflict')
  for (const [position, version] of active.entries()) {
    const source = sources[position]!
    if (
      numberValue(version as Row, 'segmentIndex') !== source.index ||
      text(version as Row, 'id') !== source.versionId ||
      numberValue(version as Row, 'versionNumber') !== source.versionNumber
    ) {
      throw new JmStoreConflictError('composition_conflict')
    }
  }
  const latest = await transaction.jmFinalComposition.findFirst({
    where: { taskId: input.taskId, ...scopeFields(input.scope) },
    orderBy: [{ versionNumber: 'desc' }],
  })
  const nextNumber = latest ? numberValue(latest as Row, 'versionNumber') + 1 : 1
  if (nextNumber !== input.versionNumber) throw new JmStoreConflictError('composition_conflict')
}

async function createCompositionTransaction(
  transaction: BusinessModels,
  input: JmCreateFinalCompositionStoreInput,
): Promise<Row> {
  await assertCompositionFresh(transaction, input)
  const created = await transaction.jmFinalComposition.create({
    data: {
      id: input.id,
      taskId: input.taskId,
      ...scopeFields(input.scope),
      versionNumber: input.versionNumber,
      sourceSegments: [...input.sourceSegments].map((source) => ({ ...source })),
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: BigInt(input.byteSize),
      sha256: input.sha256,
      durationSeconds: input.durationSeconds,
      width: input.width,
      height: input.height,
      fps: input.fps,
      frameCount: input.frameCount,
      videoCodec: input.videoCodec,
      pixelFormat: input.pixelFormat,
      audioCodec: input.audioCodec,
      audioChannels: input.audioChannels,
      audioSampleRate: input.audioSampleRate,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      assetId: input.assetId,
      assetLinkId: input.assetLinkId,
      assetName: input.assetName,
      archiveId: input.archiveId,
      archiveItemId: input.archiveItemId,
      archiveKey: input.archiveKey,
      archiveDate: input.archiveDate,
      archiveManifestSha256: input.archiveManifestSha256,
      licenseProvider: input.licenseProvider,
      licenseAuthorized: input.licenseAuthorized,
      watermarkErase: input.watermarkErase,
      createdByUserId: input.createdByUserId,
      createdAt: input.now,
      updatedAt: input.now,
    },
  })
  return created as Row
}

export function compositionStoreOperations(client: ConnectedBusinessClient) {
  return {
    async finalCompositionsForTask(taskId: string, scope: JmProjectScope) {
      const rows = await client.jmFinalComposition.findMany({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ versionNumber: 'desc' }, { id: 'asc' }],
      })
      return rows.map((row) => toJmFinalCompositionRecord(row as Row))
    },
    async createFinalComposition(input: JmCreateFinalCompositionStoreInput) {
      try {
        const row = await client.$transaction((transaction) =>
          createCompositionTransaction(transaction, input),
        )
        return toJmFinalCompositionRecord(row)
      } catch (error) {
        if (isUniqueViolation(error)) throw new JmStoreConflictError('composition_conflict')
        throw error
      }
    },
  }
}
