import type { RemakeOcrLine } from './types.ts'

export const OCR_MIN_CONFIDENCE = 0.65

const pageNumber = /^\p{Decimal_Number}{1,3}(?:[ /]+\p{Decimal_Number}{1,3})?$/u

function isCaption({ box, confidence, text }: RemakeOcrLine): boolean {
  const [, top, , height] = box
  return (
    (confidence === null || confidence >= OCR_MIN_CONFIDENCE) &&
    height >= 0.017 &&
    top >= 0.055 &&
    top <= 0.92 &&
    !pageNumber.test(text)
  )
}

function compareCaptions(a: RemakeOcrLine, b: RemakeOcrLine): number {
  // UTF-8 byte order preserves Unicode code point order even for supplementary characters.
  return (
    a.box[1] - b.box[1] ||
    Buffer.compare(Buffer.from(a.text), Buffer.from(b.text)) ||
    a.box[0] - b.box[0] ||
    a.box[2] - b.box[2] ||
    a.box[3] - b.box[3]
  )
}

function coordinate(value: number): number {
  // Exact halfway cases at four decimal places are odd multiples of 1/32.
  if (Number.isInteger(value * 32) && (value * 32) % 4 === 1) return Math.floor(value * 10000) / 10000
  return Number(value.toFixed(4))
}

export function captionLines(lines: readonly RemakeOcrLine[]): RemakeOcrLine[] {
  return lines
    .filter(isCaption)
    .map((line) => ({ ...line, text: Array.from(line.text).slice(0, 110).join('') }))
    .sort(compareCaptions)
    .slice(0, 6)
    .map(({ box: [x, y, width, height], ...line }) => ({
      ...line,
      box: [coordinate(x), coordinate(y), coordinate(width), coordinate(height)],
    }))
}
