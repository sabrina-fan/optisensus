import {
  businessDbNull,
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { rowDate, rowNumber, rowOptionalDate, rowOptionalText, rowText } from './asset-records.js'
import type { ProbeResultV3 } from './mp-003-contract.js'

type Row = Record<string, unknown>

export type RemakeScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: 'ic'
}

export type RemakeReferenceRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly projectId: string
  readonly assetId: string
  readonly sourceVersionId: string
  readonly sourceObjectVersion: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly fileName: string
  readonly probe: ProbeResultV3
  readonly createdByUserId: string
  readonly createdAt: string
}

export type RemakeFrameError = {
  readonly code: string
  readonly message: string
  readonly reason?: string
}

export type RemakeFrameStatus = 'pending' | 'ready' | 'rejected'

export type RemakeFrameRecord = {
  readonly id: string
  readonly referenceId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly projectId: string
  readonly requestKey: string
  readonly requestedTime: string
  readonly selectionJson: unknown
  readonly requestJson: unknown
  readonly status: RemakeFrameStatus
  readonly taskId: string
  readonly intentKey: string
  readonly taskStatus: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly resultJson: unknown
  readonly errorJson: RemakeFrameError | null
  readonly createdByUserId: string
  readonly verifiedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type RemakeFramePatch = {
  readonly status: RemakeFrameStatus
  readonly taskStatus: string
  readonly executionId: string | null
  readonly usageId: string | null
  readonly resultJson: unknown
  readonly errorJson: RemakeFrameError | null
  readonly verifiedAt: string | null
}

export type RemakeStore = {
  findReference(scope: RemakeScope, referenceId: string): Promise<RemakeReferenceRecord | null>
  findReferenceBySource(
    scope: RemakeScope,
    assetId: string,
    sourceVersionId: string,
  ): Promise<RemakeReferenceRecord | null>
  listReferences(scope: RemakeScope): Promise<RemakeReferenceRecord[]>
  createReference(
    record: RemakeReferenceRecord,
  ): Promise<{ readonly record: RemakeReferenceRecord; readonly created: boolean }>
  findFrame(scope: RemakeScope, referenceId: string, frameId: string): Promise<RemakeFrameRecord | null>
  findFrameByRequestKey(
    scope: RemakeScope,
    referenceId: string,
    requestKey: string,
  ): Promise<RemakeFrameRecord | null>
  listFrames(scope: RemakeScope, referenceId: string): Promise<RemakeFrameRecord[]>
  createFrame(
    record: RemakeFrameRecord,
  ): Promise<{ readonly record: RemakeFrameRecord; readonly created: boolean }>
  updatePendingFrame(
    scope: RemakeScope,
    referenceId: string,
    frameId: string,
    patch: RemakeFramePatch,
    now: Date,
  ): Promise<RemakeFrameRecord | null>
  disconnect(): Promise<void>
}

function scopeWhere(scope: RemakeScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function statusOf(value: string): RemakeFrameStatus {
  return value === 'ready' || value === 'rejected' ? value : 'pending'
}

function errorOf(value: unknown): RemakeFrameError | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Row
  if (typeof record.code !== 'string' || typeof record.message !== 'string') return null
  return {
    code: record.code,
    message: record.message,
    ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
  }
}

function toReferenceRecord(row: Row): RemakeReferenceRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: rowText(row, 'projectId'),
    assetId: rowText(row, 'assetId'),
    sourceVersionId: rowText(row, 'sourceVersionId'),
    sourceObjectVersion: rowText(row, 'sourceObjectVersion'),
    sha256: rowText(row, 'sha256'),
    byteSize: rowNumber(row, 'byteSize'),
    contentType: rowText(row, 'contentType'),
    fileName: rowText(row, 'fileName'),
    probe: row.probeJson as ProbeResultV3,
    createdByUserId: rowText(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
  }
}

function toFrameRecord(row: Row): RemakeFrameRecord {
  return {
    id: rowText(row, 'id'),
    referenceId: rowText(row, 'referenceId'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: 'ic',
    projectId: rowText(row, 'projectId'),
    requestKey: rowText(row, 'requestKey'),
    requestedTime: rowText(row, 'requestedTime'),
    selectionJson: row.selectionJson,
    requestJson: row.requestJson,
    status: statusOf(rowText(row, 'status')),
    taskId: rowText(row, 'taskId'),
    intentKey: rowText(row, 'intentKey'),
    taskStatus: rowText(row, 'taskStatus'),
    executionId: rowOptionalText(row, 'executionId'),
    usageId: rowOptionalText(row, 'usageId'),
    resultJson: row.resultJson,
    errorJson: errorOf(row.errorJson),
    createdByUserId: rowText(row, 'createdByUserId'),
    verifiedAt: rowOptionalDate(row, 'verifiedAt'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

function referenceData(record: RemakeReferenceRecord): Row {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    assetId: record.assetId,
    sourceVersionId: record.sourceVersionId,
    sourceObjectVersion: record.sourceObjectVersion,
    sha256: record.sha256,
    byteSize: BigInt(record.byteSize),
    contentType: record.contentType,
    fileName: record.fileName,
    probeJson: record.probe,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

function frameData(record: RemakeFrameRecord, dbNull: object): Row {
  return {
    id: record.id,
    referenceId: record.referenceId,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    requestKey: record.requestKey,
    requestedTime: record.requestedTime,
    selectionJson: record.selectionJson,
    requestJson: record.requestJson,
    status: record.status,
    taskId: record.taskId,
    intentKey: record.intentKey,
    taskStatus: record.taskStatus,
    executionId: record.executionId,
    usageId: record.usageId,
    resultJson: record.resultJson === null ? dbNull : record.resultJson,
    errorJson: record.errorJson === null ? dbNull : record.errorJson,
    createdByUserId: record.createdByUserId,
    verifiedAt: record.verifiedAt === null ? null : new Date(record.verifiedAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

async function findReferenceRow(
  client: ConnectedBusinessClient | BusinessModels,
  scope: RemakeScope,
  referenceId: string,
): Promise<Row | null> {
  return (await client.remakeReference.findFirst({
    where: { id: referenceId, ...scopeWhere(scope) },
  })) as Row | null
}

async function findFrameRow(
  client: ConnectedBusinessClient | BusinessModels,
  scope: RemakeScope,
  referenceId: string,
  frameId: string,
): Promise<Row | null> {
  return (await client.remakeFrameBase.findFirst({
    where: { id: frameId, referenceId, ...scopeWhere(scope) },
  })) as Row | null
}

function operations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async findReference(scope: RemakeScope, referenceId: string): Promise<RemakeReferenceRecord | null> {
      const row = await findReferenceRow(client, scope, referenceId)
      return row === null ? null : toReferenceRecord(row)
    },
    async findReferenceBySource(
      scope: RemakeScope,
      assetId: string,
      sourceVersionId: string,
    ): Promise<RemakeReferenceRecord | null> {
      const row = (await client.remakeReference.findFirst({
        where: { assetId, sourceVersionId, ...scopeWhere(scope) },
      })) as Row | null
      return row === null ? null : toReferenceRecord(row)
    },
    async listReferences(scope: RemakeScope): Promise<RemakeReferenceRecord[]> {
      const rows = (await client.remakeReference.findMany({
        where: scopeWhere(scope),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })) as Row[]
      return rows.map(toReferenceRecord)
    },
    async createReference(
      record: RemakeReferenceRecord,
    ): Promise<{ readonly record: RemakeReferenceRecord; readonly created: boolean }> {
      const where = {
        workspaceId: record.workspaceId,
        ownerNamespace: record.ownerNamespace,
        projectId: record.projectId,
        assetId: record.assetId,
        sourceVersionId: record.sourceVersionId,
      }
      const existing = (await client.remakeReference.findFirst({ where })) as Row | null
      if (existing !== null) return { record: toReferenceRecord(existing), created: false }
      try {
        const row = (await client.remakeReference.create({ data: referenceData(record) })) as Row
        return { record: toReferenceRecord(row), created: true }
      } catch (error) {
        if ((error as { code?: unknown }).code !== 'P2002') throw error
        const raced = (await client.remakeReference.findFirst({ where })) as Row | null
        if (raced === null) throw error
        return { record: toReferenceRecord(raced), created: false }
      }
    },
    async findFrame(
      scope: RemakeScope,
      referenceId: string,
      frameId: string,
    ): Promise<RemakeFrameRecord | null> {
      const row = await findFrameRow(client, scope, referenceId, frameId)
      return row === null ? null : toFrameRecord(row)
    },
    async findFrameByRequestKey(
      scope: RemakeScope,
      referenceId: string,
      requestKey: string,
    ): Promise<RemakeFrameRecord | null> {
      const row = (await client.remakeFrameBase.findFirst({
        where: { referenceId, requestKey, ...scopeWhere(scope) },
      })) as Row | null
      return row === null ? null : toFrameRecord(row)
    },
    async listFrames(scope: RemakeScope, referenceId: string): Promise<RemakeFrameRecord[]> {
      const rows = (await client.remakeFrameBase.findMany({
        where: { referenceId, ...scopeWhere(scope) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })) as Row[]
      return rows.map(toFrameRecord)
    },
    async createFrame(
      record: RemakeFrameRecord,
    ): Promise<{ readonly record: RemakeFrameRecord; readonly created: boolean }> {
      const where = {
        referenceId: record.referenceId,
        requestKey: record.requestKey,
        ...scopeWhere(record),
      }
      const existing = (await client.remakeFrameBase.findFirst({ where })) as Row | null
      if (existing !== null) return { record: toFrameRecord(existing), created: false }
      try {
        const row = (await client.remakeFrameBase.create({
          data: frameData(record, dbNull),
        })) as Row
        return { record: toFrameRecord(row), created: true }
      } catch (error) {
        if ((error as { code?: unknown }).code !== 'P2002') throw error
        const raced = (await client.remakeFrameBase.findFirst({ where })) as Row | null
        if (raced === null) throw error
        return { record: toFrameRecord(raced), created: false }
      }
    },
    async updatePendingFrame(
      scope: RemakeScope,
      referenceId: string,
      frameId: string,
      patch: RemakeFramePatch,
      now: Date,
    ): Promise<RemakeFrameRecord | null> {
      const updated = await client.remakeFrameBase.updateMany({
        where: {
          id: frameId,
          referenceId,
          ...scopeWhere(scope),
          status: 'pending',
        },
        data: {
          status: patch.status,
          taskStatus: patch.taskStatus,
          executionId: patch.executionId,
          usageId: patch.usageId,
          resultJson: patch.resultJson === null ? dbNull : patch.resultJson,
          errorJson: patch.errorJson === null ? dbNull : patch.errorJson,
          verifiedAt: patch.verifiedAt === null ? null : new Date(patch.verifiedAt),
          updatedAt: now,
        },
      })
      if (updated.count === 0) {
        const current = await findFrameRow(client, scope, referenceId, frameId)
        return current === null ? null : toFrameRecord(current)
      }
      const row = await findFrameRow(client, scope, referenceId, frameId)
      return row === null ? null : toFrameRecord(row)
    },
    disconnect: () => client.$disconnect(),
  }
}

export async function connectRemakeStore(canvasUrl: string): Promise<RemakeStore> {
  const client = await connectGeneratedClient('business', canvasUrl)
  const dbNull = await businessDbNull()
  return operations(client, dbNull)
}
