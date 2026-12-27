import assert from 'node:assert/strict'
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

export type WardrobeExtractionView = {
  id: string
  cache_key: string
  source_version_id: string
  source_sha256: string
  crop_version: string
  crop_region: { x: number; y: number; width: number; height: number }
  platform_version_id: string
  image_sha256: string
  byte_size: number
  width: number
  height: number
  execution_id: string
  extracted_at: string
  quality: Record<string, unknown>
}

export type ExtractionBody = {
  status: string
  task_id: string
  task_version: number
  cache_hit: boolean
  extraction: WardrobeExtractionView
  first_segment_wardrobe: Record<string, unknown>
  used_segment_indexes: number[]
  frozen_affected_indexes: number[]
  stale_segment_indexes: number[]
  unchanged_segment_indexes: number[]
}

function recordOf(value: unknown, field: string): Record<string, unknown> {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value), `${field} 必须是对象`)
  return value as Record<string, unknown>
}

function textOf(record: Record<string, unknown>, field: string): string {
  const value = record[field]
  if (typeof value !== 'string') assert.fail(`${field} 必须是字符串`)
  return value
}

function numberOf(record: Record<string, unknown>, field: string): number {
  const value = record[field]
  assert.ok(typeof value === 'number' && Number.isFinite(value), `${field} 必须是有限数字`)
  return value
}

function booleanOf(record: Record<string, unknown>, field: string): boolean {
  const value = record[field]
  if (typeof value !== 'boolean') assert.fail(`${field} 必须是布尔值`)
  return value
}

function numbersOf(record: Record<string, unknown>, field: string): number[] {
  const value = record[field]
  assert.ok(Array.isArray(value), `${field} 必须是数字数组`)
  return value.map((entry, index) => {
    assert.ok(typeof entry === 'number' && Number.isSafeInteger(entry), `${field}[${index}] 必须是整数`)
    return entry
  })
}

function cropRegionOf(value: unknown): WardrobeExtractionView['crop_region'] {
  const record = recordOf(value, 'extraction.crop_region')
  return {
    x: numberOf(record, 'x'),
    y: numberOf(record, 'y'),
    width: numberOf(record, 'width'),
    height: numberOf(record, 'height'),
  }
}

function extractionViewOf(value: unknown): WardrobeExtractionView {
  const record = recordOf(value, 'extraction')
  return {
    id: textOf(record, 'id'),
    cache_key: textOf(record, 'cache_key'),
    source_version_id: textOf(record, 'source_version_id'),
    source_sha256: textOf(record, 'source_sha256'),
    crop_version: textOf(record, 'crop_version'),
    crop_region: cropRegionOf(record.crop_region),
    platform_version_id: textOf(record, 'platform_version_id'),
    image_sha256: textOf(record, 'image_sha256'),
    byte_size: numberOf(record, 'byte_size'),
    width: numberOf(record, 'width'),
    height: numberOf(record, 'height'),
    execution_id: textOf(record, 'execution_id'),
    extracted_at: textOf(record, 'extracted_at'),
    quality: recordOf(record.quality, 'extraction.quality'),
  }
}

export function extractionOf(response: ApiResponse, status = 200): ExtractionBody {
  const body = referenceBodyOf(response, status)
  return {
    status: 'ok',
    task_id: textOf(body, 'task_id'),
    task_version: numberOf(body, 'task_version'),
    cache_hit: booleanOf(body, 'cache_hit'),
    extraction: extractionViewOf(body.extraction),
    first_segment_wardrobe: recordOf(body.first_segment_wardrobe, 'first_segment_wardrobe'),
    used_segment_indexes: numbersOf(body, 'used_segment_indexes'),
    frozen_affected_indexes: numbersOf(body, 'frozen_affected_indexes'),
    stale_segment_indexes: numbersOf(body, 'stale_segment_indexes'),
    unchanged_segment_indexes: numbersOf(body, 'unchanged_segment_indexes'),
  }
}
