import type { JmTask } from './narration-types.ts'
import type { JmTourDetail, TourPacingSummary } from './narration-tour-types.ts'

export type TourWriteResult = {
  task: JmTask
  updatedSegments: number[]
  unchangedSegments: number[]
  pacing: TourPacingSummary | null
  tour: JmTourDetail
}

export type TourReadResult = {
  task: JmTask
  tour: JmTourDetail
}
