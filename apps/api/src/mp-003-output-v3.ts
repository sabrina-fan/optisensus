import {
  hasExactKeys,
  intInRange,
  isRecord,
  matchesSha,
  nonEmpty,
  type Row,
} from './mp-003-validation-common.ts'
export type MediaOutputFormatV3 = 'mp4' | 'm4a' | 'wav'
const MEDIA_OUTPUT_COMMON_KEYS = [
  'byteSize',
  'sha256',
  'contentType',
  'objectVersion',
  'sourceObjectVersions',
  'format',
  'durationPts',
  'timeBaseNumerator',
  'timeBaseDenominator',
]

export function contentTypeForFormat(format: MediaOutputFormatV3) {
  if (format === 'wav') return 'audio/wav'
  if (format === 'm4a') return 'audio/mp4'
  return 'video/mp4'
}

function mediaOutputRequiredKeys(format: MediaOutputFormatV3): readonly string[] {
  if (format !== 'mp4') return MEDIA_OUTPUT_COMMON_KEYS
  return [...MEDIA_OUTPUT_COMMON_KEYS, 'width', 'height']
}

function checkMediaOutputFields(
  output: Row,
  expectedFormat: MediaOutputFormatV3,
  maxBytes: number,
  errors: string[],
): void {
  if (!hasExactKeys(output, mediaOutputRequiredKeys(expectedFormat))) {
    errors.push('output_fields_invalid')
  }
  if (!matchesSha(output.sha256)) errors.push('sha256_invalid')
  if (!intInRange(output.byteSize, 1) || output.byteSize > maxBytes) {
    errors.push('byte_size_invalid')
  }
  if (!nonEmpty(output.objectVersion)) errors.push('object_version_missing')
}

function checkMediaOutputTiming(output: Row, errors: string[]): void {
  if (!intInRange(output.durationPts, 1)) errors.push('duration_pts_invalid')
  if (!intInRange(output.timeBaseNumerator, 1) || !intInRange(output.timeBaseDenominator, 1)) {
    errors.push('time_base_invalid')
  }
}

function checkMediaOutputVideoSize(output: Row, expectedFormat: MediaOutputFormatV3, errors: string[]): void {
  if (expectedFormat !== 'mp4') return
  if (!intInRange(output.width, 1, 8192)) errors.push('width_invalid')
  if (!intInRange(output.height, 1, 8192)) errors.push('height_invalid')
}

export function validMediaOutputV3(output: unknown): boolean {
  if (!isRecord(output)) return false
  const { format, sourceObjectVersions } = output
  if (format !== 'mp4' && format !== 'wav' && format !== 'm4a') return false
  if (output.contentType !== contentTypeForFormat(format)) return false
  if (
    !Array.isArray(sourceObjectVersions) ||
    !intInRange(sourceObjectVersions.length, 1, 8) ||
    !sourceObjectVersions.every(nonEmpty)
  )
    return false
  return mediaOutputErrors(output, format, Number.MAX_SAFE_INTEGER).length === 0
}

export function mediaOutputErrors(output: Row, format: MediaOutputFormatV3, maxBytes: number): string[] {
  const errors: string[] = []
  checkMediaOutputFields(output, format, maxBytes, errors)
  checkMediaOutputTiming(output, errors)
  checkMediaOutputVideoSize(output, format, errors)
  return errors
}
