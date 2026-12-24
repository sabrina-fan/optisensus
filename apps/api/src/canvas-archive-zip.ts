import { crc32 } from './imports/crc.ts'

export const MAX_CANVAS_ARCHIVE_BYTES = 64 * 1024 * 1024
const MAX_ENTRIES = 10_000
const LOCAL_HEADER_SIZE = 30
const CENTRAL_HEADER_SIZE = 46
const EOCD_SIZE = 22
const UTF8_FLAG = 0x0800
const DOS_DATE = 0x0021

export type CanvasArchiveZipEntry = {
  name: string
  data: Buffer
}

export type CanvasArchiveZipErrorCode = 'too_large' | 'invalid_entry'

export class CanvasArchiveZipError extends Error {
  override readonly name = 'CanvasArchiveZipError'
  readonly code: CanvasArchiveZipErrorCode

  constructor(code: CanvasArchiveZipErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

function nameIsSafe(name: string): boolean {
  if (name.length === 0 || Buffer.byteLength(name, 'utf8') > 0xffff) return false
  if (name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/u.test(name)) return false
  for (let index = 0; index < name.length; index += 1) {
    const code = name.charCodeAt(index)
    if (code < 0x20 || code === 0x7f) return false
  }
  return name.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

function validateEntries(entries: readonly CanvasArchiveZipEntry[]): void {
  if (entries.length === 0 || entries.length > MAX_ENTRIES) {
    throw new CanvasArchiveZipError('invalid_entry', '归档成员数量不合法')
  }
  const seen = new Set<string>()
  for (const entry of entries) {
    if (!nameIsSafe(entry.name) || seen.has(entry.name)) {
      throw new CanvasArchiveZipError('invalid_entry', '归档成员名称不合法')
    }
    if (entry.data.length > MAX_CANVAS_ARCHIVE_BYTES) {
      throw new CanvasArchiveZipError('too_large', '画布归档超过大小上限')
    }
    seen.add(entry.name)
  }
}

type PreparedEntry = {
  name: Buffer
  data: Buffer
  crc: number
  offset: number
}

function prepareEntries(entries: readonly CanvasArchiveZipEntry[]): {
  prepared: PreparedEntry[]
  directoryOffset: number
  directorySize: number
  totalSize: number
} {
  let offset = 0
  let directorySize = 0
  const prepared: PreparedEntry[] = []
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    prepared.push({ name, data: entry.data, crc: crc32(entry.data), offset })
    offset += LOCAL_HEADER_SIZE + name.length + entry.data.length
    directorySize += CENTRAL_HEADER_SIZE + name.length
  }
  const totalSize = offset + directorySize + EOCD_SIZE
  if (totalSize > MAX_CANVAS_ARCHIVE_BYTES) {
    throw new CanvasArchiveZipError('too_large', '画布归档超过大小上限')
  }
  return { prepared, directoryOffset: offset, directorySize, totalSize }
}

function writeLocalHeader(target: Buffer, offset: number, entry: PreparedEntry): void {
  target.writeUInt32LE(0x04034b50, offset)
  target.writeUInt16LE(20, offset + 4)
  target.writeUInt16LE(UTF8_FLAG, offset + 6)
  target.writeUInt16LE(0, offset + 8)
  target.writeUInt16LE(0, offset + 10)
  target.writeUInt16LE(DOS_DATE, offset + 12)
  target.writeUInt32LE(entry.crc, offset + 14)
  target.writeUInt32LE(entry.data.length, offset + 18)
  target.writeUInt32LE(entry.data.length, offset + 22)
  target.writeUInt16LE(entry.name.length, offset + 26)
  target.writeUInt16LE(0, offset + 28)
}

function writeCentralHeader(target: Buffer, offset: number, entry: PreparedEntry): void {
  target.writeUInt32LE(0x02014b50, offset)
  target.writeUInt16LE(20, offset + 4)
  target.writeUInt16LE(20, offset + 6)
  target.writeUInt16LE(UTF8_FLAG, offset + 8)
  target.writeUInt16LE(0, offset + 10)
  target.writeUInt16LE(0, offset + 12)
  target.writeUInt16LE(DOS_DATE, offset + 14)
  target.writeUInt32LE(entry.crc, offset + 16)
  target.writeUInt32LE(entry.data.length, offset + 20)
  target.writeUInt32LE(entry.data.length, offset + 24)
  target.writeUInt16LE(entry.name.length, offset + 28)
  target.writeUInt16LE(0, offset + 30)
  target.writeUInt16LE(0, offset + 32)
  target.writeUInt16LE(0, offset + 34)
  target.writeUInt16LE(0, offset + 36)
  target.writeUInt32LE(0, offset + 38)
  target.writeUInt32LE(entry.offset, offset + 42)
}

function writeLocalEntries(target: Buffer, prepared: readonly PreparedEntry[]): void {
  for (const entry of prepared) {
    writeLocalHeader(target, entry.offset, entry)
    entry.name.copy(target, entry.offset + LOCAL_HEADER_SIZE)
    entry.data.copy(target, entry.offset + LOCAL_HEADER_SIZE + entry.name.length)
  }
}

function writeDirectory(target: Buffer, prepared: readonly PreparedEntry[], directoryOffset: number): void {
  let cursor = directoryOffset
  for (const entry of prepared) {
    const nameOffset = cursor + CENTRAL_HEADER_SIZE
    writeCentralHeader(target, cursor, entry)
    entry.name.copy(target, nameOffset)
    cursor = nameOffset + entry.name.length
  }
}

function writeEndRecord(
  target: Buffer,
  offset: number,
  count: number,
  directorySize: number,
  directoryOffset: number,
): void {
  target.writeUInt32LE(0x06054b50, offset)
  target.writeUInt16LE(0, offset + 4)
  target.writeUInt16LE(0, offset + 6)
  target.writeUInt16LE(count, offset + 8)
  target.writeUInt16LE(count, offset + 10)
  target.writeUInt32LE(directorySize, offset + 12)
  target.writeUInt32LE(directoryOffset, offset + 16)
  target.writeUInt16LE(0, offset + 20)
}

export function buildCanvasArchiveZip(entries: readonly CanvasArchiveZipEntry[]): Buffer {
  validateEntries(entries)
  const { prepared, directoryOffset, directorySize, totalSize } = prepareEntries(entries)
  const output = Buffer.alloc(totalSize)
  writeLocalEntries(output, prepared)
  writeDirectory(output, prepared, directoryOffset)
  writeEndRecord(output, directoryOffset + directorySize, prepared.length, directorySize, directoryOffset)
  return output
}
