import type { JmJsonObject } from './jm/types.js'
import type { JmTourOperationKind } from './jm/tour-records.js'
import type { TourRouteSource } from './jm/tour/types.js'

export type JmTourInitialStateStoreInput = {
  routeVersionId: string
  operationId: string
  snapshot: JmJsonObject
  snapshotDigest: string
  updatedSegments: readonly number[]
  unchangedSegments: readonly number[]
  summary: JmJsonObject
  createdByUserId: string
}

export type JmTourUpdateStoreInput = {
  routeVersionId: string
  operationId: string
  routeVersion: number
  source: TourRouteSource
  kind: JmTourOperationKind
  beforeTaskVersion: number
  beforeRouteVersion: number | null
  beforeSnapshot: JmJsonObject | null
  afterSnapshot: JmJsonObject
  snapshotDigest: string
  updatedSegments: readonly number[]
  unchangedSegments: readonly number[]
  summary: JmJsonObject
  createdByUserId: string
}
