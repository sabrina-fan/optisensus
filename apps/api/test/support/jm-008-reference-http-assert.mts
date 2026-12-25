import type { ApiResponse } from './identity-http-client.mts'
import { referenceBodyOf } from './jm-008-reference-http-flow.mts'

export const PERSON_CROP = { x: 110, y: 224, width: 500, height: 800 }
export const WARDROBE_CROP = { x: 20, y: 20, width: 300, height: 300 }

export function processedOf(reference: Record<string, unknown>): Record<string, unknown> {
  return reference.processed as Record<string, unknown>
}

export function sourceOf(reference: Record<string, unknown>): Record<string, unknown> {
  return reference.source as Record<string, unknown>
}

export type ExtractionBody = {
  status: string
  task_id: string
  task_version: number
  cache_hit: boolean
  extraction: Record<string, unknown>
  first_segment_wardrobe: Record<string, unknown>
  used_segment_indexes: number[]
  frozen_affected_indexes: number[]
  stale_segment_indexes: number[]
  unchanged_segment_indexes: number[]
}

export function extractionOf(response: ApiResponse, status = 200): ExtractionBody {
  return referenceBodyOf(response, status) as unknown as ExtractionBody
}
