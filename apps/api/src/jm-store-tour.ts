import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { toJmTourOperationRecord, toJmTourRouteVersionRecord } from './jm-store-tour-records.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmTourInitialStateStoreInput, JmTourUpdateStoreInput } from './jm-store-tour-types.js'
import type { JmTourOperationRecord, JmTourRouteVersionRecord } from './jm/tour-records.js'

type Row = Record<string, unknown>

function scopeFields(scope: JmProjectScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function jsonOrNull(value: unknown, dbNull: object): unknown {
  return value === null ? dbNull : value
}

type TourInitialRowsInput = {
  transaction: BusinessModels
  taskId: string
  scope: JmProjectScope
  tour: JmTourInitialStateStoreInput
  now: Date
  dbNull: object
}

export async function createTourInitialRows(input: TourInitialRowsInput): Promise<void> {
  const { transaction, taskId, scope, tour: data, now, dbNull } = input
  await transaction.jmTourRouteVersion.create({
    data: {
      id: data.routeVersionId,
      taskId,
      ...scopeFields(scope),
      routeVersion: 1,
      taskVersion: 1,
      source: 'initial',
      snapshot: data.snapshot,
      snapshotDigest: data.snapshotDigest,
      createdByUserId: data.createdByUserId,
      createdAt: now,
    },
  })
  await transaction.jmTourOperation.create({
    data: {
      id: data.operationId,
      taskId,
      ...scopeFields(scope),
      sequence: 1,
      kind: 'initial',
      beforeTaskVersion: 0,
      afterTaskVersion: 1,
      beforeRouteVersion: null,
      afterRouteVersion: 1,
      beforeSnapshot: jsonOrNull(null, dbNull) as undefined,
      afterSnapshot: data.snapshot,
      updatedSegments: [...data.updatedSegments],
      unchangedSegments: [...data.unchangedSegments],
      summary: data.summary,
      createdByUserId: data.createdByUserId,
      createdAt: now,
    },
  })
}

type TourUpdateRowsInput = {
  transaction: BusinessModels
  taskId: string
  scope: JmProjectScope
  tour: JmTourUpdateStoreInput
  now: Date
  dbNull: object
}

export async function createTourUpdateRows(input: TourUpdateRowsInput): Promise<void> {
  const { transaction, taskId, scope, tour: data, now, dbNull } = input
  const last = await transaction.jmTourOperation.findFirst({
    where: { taskId, ...scopeFields(scope) },
    orderBy: { sequence: 'desc' },
  })
  const sequence = last ? Number((last as Row).sequence ?? 0) + 1 : 1
  await transaction.jmTourRouteVersion.create({
    data: {
      id: data.routeVersionId,
      taskId,
      ...scopeFields(scope),
      routeVersion: data.routeVersion,
      taskVersion: data.beforeTaskVersion + 1,
      source: data.source,
      snapshot: data.afterSnapshot,
      snapshotDigest: data.snapshotDigest,
      createdByUserId: data.createdByUserId,
      createdAt: now,
    },
  })
  await transaction.jmTourOperation.create({
    data: {
      id: data.operationId,
      taskId,
      ...scopeFields(scope),
      sequence,
      kind: data.kind,
      beforeTaskVersion: data.beforeTaskVersion,
      afterTaskVersion: data.beforeTaskVersion + 1,
      beforeRouteVersion: data.beforeRouteVersion,
      afterRouteVersion: data.routeVersion,
      beforeSnapshot:
        data.beforeSnapshot === null ? (jsonOrNull(null, dbNull) as undefined) : data.beforeSnapshot,
      afterSnapshot: data.afterSnapshot,
      updatedSegments: [...data.updatedSegments],
      unchangedSegments: [...data.unchangedSegments],
      summary: data.summary,
      createdByUserId: data.createdByUserId,
      createdAt: now,
    },
  })
}

export function tourStoreOperations(client: ConnectedBusinessClient) {
  return {
    async tourRouteVersionsFor(taskId: string, scope: JmProjectScope): Promise<JmTourRouteVersionRecord[]> {
      const rows = await client.jmTourRouteVersion.findMany({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ routeVersion: 'desc' }],
        take: 100,
      })
      return rows.map((row) => toJmTourRouteVersionRecord(row as Row))
    },
    async tourOperationsFor(taskId: string, scope: JmProjectScope): Promise<JmTourOperationRecord[]> {
      const rows = await client.jmTourOperation.findMany({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ sequence: 'desc' }],
        take: 100,
      })
      return rows.map((row) => toJmTourOperationRecord(row as Row))
    },
  }
}
