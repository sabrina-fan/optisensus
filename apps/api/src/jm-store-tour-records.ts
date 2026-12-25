import {
  dateValue,
  jsonObject,
  numberValue,
  optionalNumber,
  text,
  workbenchValue,
  type Row,
} from './jm-store-records.js'
import type { TourRouteSource } from './jm/tour/types.ts'
import type {
  JmTourOperationKind,
  JmTourOperationRecord,
  JmTourRouteVersionRecord,
} from './jm/tour-records.ts'

function numberArray(row: Row, key: string): number[] {
  const value = row[key]
  if (!Array.isArray(value)) throw new Error(`JM 记录字段 ${key} 损坏`)
  const result: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0) {
      throw new Error(`JM 记录字段 ${key} 损坏`)
    }
    result.push(item)
  }
  return result
}

const TOUR_SOURCES: readonly TourRouteSource[] = [
  'initial',
  'save_plan',
  'optimize_pending',
  'replan',
  'save_segments',
  'update_task',
]
const TOUR_KINDS: readonly JmTourOperationKind[] = [
  'initial',
  'save_plan',
  'optimize_pending',
  'replan',
  'save_segments',
  'update_task',
]

export function toJmTourRouteVersionRecord(row: Row): JmTourRouteVersionRecord {
  const source = row.source
  if (typeof source !== 'string' || !(TOUR_SOURCES as readonly string[]).includes(source)) {
    throw new Error('JM 带看路线版本来源损坏')
  }
  const snapshot = jsonObject(row, 'snapshot')
  if (snapshot === null) throw new Error('JM 带看路线快照损坏')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    routeVersion: numberValue(row, 'routeVersion'),
    taskVersion: numberValue(row, 'taskVersion'),
    source: source as TourRouteSource,
    snapshot: snapshot as JmTourRouteVersionRecord['snapshot'],
    snapshotDigest: text(row, 'snapshotDigest'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
  }
}

export function toJmTourOperationRecord(row: Row): JmTourOperationRecord {
  const kind = row.kind
  if (typeof kind !== 'string' || !(TOUR_KINDS as readonly string[]).includes(kind)) {
    throw new Error('JM 带看操作类型损坏')
  }
  const beforeSnapshot = jsonObject(row, 'beforeSnapshot')
  const afterSnapshot = jsonObject(row, 'afterSnapshot')
  const summary = jsonObject(row, 'summary')
  if (afterSnapshot === null || summary === null) throw new Error('JM 带看操作快照损坏')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    projectId: text(row, 'projectId'),
    sequence: numberValue(row, 'sequence'),
    kind: kind as JmTourOperationKind,
    beforeTaskVersion: numberValue(row, 'beforeTaskVersion'),
    afterTaskVersion: numberValue(row, 'afterTaskVersion'),
    beforeRouteVersion: optionalNumber(row, 'beforeRouteVersion'),
    afterRouteVersion: numberValue(row, 'afterRouteVersion'),
    beforeSnapshot: beforeSnapshot as JmTourOperationRecord['beforeSnapshot'],
    afterSnapshot: afterSnapshot as JmTourOperationRecord['afterSnapshot'],
    updatedSegments: numberArray(row, 'updatedSegments'),
    unchangedSegments: numberArray(row, 'unchangedSegments'),
    summary: summary as JmTourOperationRecord['summary'],
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row, 'createdAt'),
  }
}
