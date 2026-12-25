import { scaledDimensions, type FrameMediaTime, type StudioTimeBase } from './frame-studio-rational.ts'

export type StudioStaticImageType = 'image/png' | 'image/jpeg' | 'image/webp'

export type StudioAttachmentKind = 'static' | 'current'

export type StudioAttachment = {
  readonly id: string
  readonly kind: StudioAttachmentKind
  readonly sequence: number
  readonly seconds: string
  readonly versionId: string
  readonly fileName: string
  readonly contentType: StudioStaticImageType
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly marker: string
  readonly label: string
  readonly sha256?: string
}

export type GenericAttachmentNormalization = {
  readonly original: { readonly width: number; readonly height: number }
  readonly normalized: { readonly width: number; readonly height: number }
  readonly maxLongEdge: 1920
}

export function normalizeGenericAttachment(width: number, height: number): GenericAttachmentNormalization {
  return {
    original: { width, height },
    normalized: scaledDimensions(width, height, 1920),
    maxLongEdge: 1920,
  }
}

export function jobAttachmentOf(entry: StudioAttachment): Record<string, unknown> {
  return {
    sequence: entry.sequence,
    seconds: entry.seconds,
    versionId: entry.versionId,
    contentType: entry.contentType,
    byteSize: entry.byteSize,
    width: entry.width,
    height: entry.height,
    marker: entry.marker,
    ...(entry.sha256 === undefined ? {} : { sha256: entry.sha256 }),
  }
}

export function staticSavedSecondsOf(point: FrameMediaTime, timeBase: StudioTimeBase): string {
  void timeBase
  const numerator = BigInt(point.pts) * BigInt(point.timeBaseNumerator) * 1000n
  const denominator = BigInt(point.timeBaseDenominator)
  const whole = numerator / denominator
  const remainder = numerator % denominator
  const rounded = remainder * 2n >= denominator ? whole + 1n : whole
  return `${rounded / 1000n}.${String(rounded % 1000n).padStart(3, '0')}`
}
