import type { JmJsonObject, JmWorkbench } from './types.ts'
import type { TourRouteSource } from './tour/types.ts'

export type JmTourRouteVersionRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  routeVersion: number
  taskVersion: number
  source: TourRouteSource
  snapshot: JmJsonObject
  snapshotDigest: string
  createdByUserId: string
  createdAt: string
}

export type JmTourOperationKind =
  | 'initial'
  | 'save_plan'
  | 'optimize_pending'
  | 'replan'
  | 'save_segments'
  | 'update_task'

export type JmTourOperationRecord = {
  id: string
  taskId: string
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
  projectId: string
  sequence: number
  kind: JmTourOperationKind
  beforeTaskVersion: number
  afterTaskVersion: number
  beforeRouteVersion: number | null
  afterRouteVersion: number
  beforeSnapshot: JmJsonObject | null
  afterSnapshot: JmJsonObject
  updatedSegments: number[]
  unchangedSegments: number[]
  summary: JmJsonObject
  createdByUserId: string
  createdAt: string
}
