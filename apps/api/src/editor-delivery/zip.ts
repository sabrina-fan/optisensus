import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { crc32 } from '../imports/crc.ts'

const MAX_PROJECT_ZIP_BYTES = 256 * 1024 * 1024
const MAX_PROJECT_ZIP_UNCOMPRESSED = 512 * 1024 * 1024
const MAX_PROJECT_ZIP_ENTRIES = 2_000
const LOCAL_HEADER = 30
const CENTRAL_HEADER = 46
const EOCD_SIZE = 22
const UTF8_FLAG = 0x0800
const DOS_DATE = 0x0021

export type ProjectZipInput = {
  name: string
  data: Buffer
  compress: boolean
}

type PreparedEntry = {
  name: Buffer
  method: number
  crc: number
  compressed: Buffer
  uncompressedSize: number
  offset: number
}

type ZipError = 'invalid' | 'too_large'

function zipFail(kind: ZipError): never {
  throw new Error(kind === 'too_large' ? '工程包超过大小上限' : '工程包格式不合法')
}

function forbiddenName(name: string): boolean {
  const lowered = name.toLowerCase()
  if (lowered.endsWith('.log') || lowered.endsWith('.tmp') || lowered.endsWith('/render.log')) {
    return true
  }
  const base = lowered.slice(lowered.lastIndexOf('/') + 1)
  return (
    base.startsWith('.') || base === 'render.log' || base.includes('credential') || base.includes('secret')
  )
}

function hasControlChar(name: string): boolean {
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function safeNameParts(name: string): boolean {
  return name.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..')
}

export function safeZipName(name: string): boolean {
  if (name.length === 0 || Buffer.byteLength(name, 'utf8') > 0xffff) return false
  if (forbiddenName(name)) return false
  if (name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/u.test(name)) return false
  if (hasControlChar(name)) return false
  return safeNameParts(name)
}

function validateInputs(entries: readonly ProjectZipInput[]): void {
  if (entries.length === 0 || entries.length > MAX_PROJECT_ZIP_ENTRIES) zipFail('invalid')
  const seen = new Set<string>()
  let total = 0
  for (const entry of entries) {
    if (!safeZipName(entry.name) || seen.has(entry.name)) zipFail('invalid')
    seen.add(entry.name)
    total += entry.data.length
    if (total > MAX_PROJECT_ZIP_UNCOMPRESSED) zipFail('too_large')
  }
}

function prepareEntries(entries: readonly ProjectZipInput[]): {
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
    const compressed = entry.compress ? deflateRawSync(entry.data, { level: 6 }) : Buffer.from(entry.data)
    prepared.push({
      name,
      method: entry.compress ? 8 : 0,
      crc: crc32(entry.data),
      compressed,
      uncompressedSize: entry.data.length,
      offset,
    })
    offset += LOCAL_HEADER + name.length + compressed.length
    directorySize += CENTRAL_HEADER + name.length
  }
  const totalSize = offset + directorySize + EOCD_SIZE
  if (totalSize > MAX_PROJECT_ZIP_BYTES) zipFail('too_large')
  return { prepared, directoryOffset: offset, directorySize, totalSize }
}

function writeLocalHeader(target: Buffer, entry: PreparedEntry): void {
  const at = entry.offset
  target.writeUInt32LE(0x04034b50, at)
  target.writeUInt16LE(20, at + 4)
  target.writeUInt16LE(UTF8_FLAG, at + 6)
  target.writeUInt16LE(entry.method, at + 8)
  target.writeUInt16LE(0, at + 10)
  target.writeUInt16LE(DOS_DATE, at + 12)
  target.writeUInt32LE(entry.crc, at + 14)
  target.writeUInt32LE(entry.compressed.length, at + 18)
  target.writeUInt32LE(entry.uncompressedSize, at + 22)
  target.writeUInt16LE(entry.name.length, at + 26)
  target.writeUInt16LE(0, at + 28)
}

function writeCentralHeader(target: Buffer, at: number, entry: PreparedEntry): void {
  target.writeUInt32LE(0x02014b50, at)
  target.writeUInt16LE(20, at + 4)
  target.writeUInt16LE(20, at + 6)
  target.writeUInt16LE(UTF8_FLAG, at + 8)
  target.writeUInt16LE(entry.method, at + 10)
  target.writeUInt16LE(0, at + 12)
  target.writeUInt16LE(DOS_DATE, at + 14)
  target.writeUInt32LE(entry.crc, at + 16)
  target.writeUInt32LE(entry.compressed.length, at + 20)
  target.writeUInt32LE(entry.uncompressedSize, at + 24)
  target.writeUInt16LE(entry.name.length, at + 28)
  target.writeUInt16LE(0, at + 30)
  target.writeUInt16LE(0, at + 32)
  target.writeUInt16LE(0, at + 34)
  target.writeUInt16LE(0, at + 36)
  target.writeUInt32LE(0, at + 38)
  target.writeUInt32LE(entry.offset, at + 42)
}

function writeEntries(output: Buffer, prepared: readonly PreparedEntry[], directoryOffset: number): void {
  let cursor = directoryOffset
  for (const entry of prepared) {
    writeLocalHeader(output, entry)
    const localName = entry.offset + LOCAL_HEADER
    entry.name.copy(output, localName)
    entry.compressed.copy(output, localName + entry.name.length)
    writeCentralHeader(output, cursor, entry)
    entry.name.copy(output, cursor + CENTRAL_HEADER)
    cursor += CENTRAL_HEADER + entry.name.length
  }
}

function writeEnd(
  output: Buffer,
  input: { offset: number; count: number; size: number; directoryOffset: number },
): void {
  const { offset, count, size, directoryOffset } = input
  output.writeUInt32LE(0x06054b50, offset)
  output.writeUInt16LE(0, offset + 4)
  output.writeUInt16LE(0, offset + 6)
  output.writeUInt16LE(count, offset + 8)
  output.writeUInt16LE(count, offset + 10)
  output.writeUInt32LE(size, offset + 12)
  output.writeUInt32LE(directoryOffset, offset + 16)
  output.writeUInt16LE(0, offset + 20)
}

export function buildProjectZip(entries: readonly ProjectZipInput[]): Buffer {
  validateInputs(entries)
  const { prepared, directoryOffset, directorySize, totalSize } = prepareEntries(entries)
  const output = Buffer.alloc(totalSize)
  writeEntries(output, prepared, directoryOffset)
  writeEnd(output, {
    offset: directoryOffset + directorySize,
    count: prepared.length,
    size: directorySize,
    directoryOffset,
  })
  return output
}

type CentralEntry = {
  name: string
  method: number
  crc: number
  compressedSize: number
  uncompressedSize: number
  localOffset: number
}

function centralEntryAt(archive: Buffer, cursor: number): { entry: CentralEntry; nextCursor: number } {
  if (archive.readUInt32LE(cursor) !== 0x02014b50) zipFail('invalid')
  const flags = archive.readUInt16LE(cursor + 8)
  const method = archive.readUInt16LE(cursor + 10)
  const nameLength = archive.readUInt16LE(cursor + 28)
  const extraLength = archive.readUInt16LE(cursor + 30)
  const commentLength = archive.readUInt16LE(cursor + 32)
  const nameStart = cursor + CENTRAL_HEADER
  const nameEnd = nameStart + nameLength
  if (nameEnd + extraLength + commentLength > archive.length) zipFail('invalid')
  if ((flags & 0x1) !== 0 || (method !== 0 && method !== 8)) zipFail('invalid')
  const name = new TextDecoder('utf-8', { fatal: true }).decode(archive.subarray(nameStart, nameEnd))
  return {
    entry: {
      name,
      method,
      crc: archive.readUInt32LE(cursor + 16),
      compressedSize: archive.readUInt32LE(cursor + 20),
      uncompressedSize: archive.readUInt32LE(cursor + 24),
      localOffset: archive.readUInt32LE(cursor + 42),
    },
    nextCursor: nameEnd + extraLength + commentLength,
  }
}

function payloadOf(archive: Buffer, entry: CentralEntry): Buffer {
  const at = entry.localOffset
  if (at + LOCAL_HEADER > archive.length || archive.readUInt32LE(at) !== 0x04034b50) {
    zipFail('invalid')
  }
  const nameLength = archive.readUInt16LE(at + 26)
  const extraLength = archive.readUInt16LE(at + 28)
  const dataStart = at + LOCAL_HEADER + nameLength + extraLength
  if (dataStart + entry.compressedSize > archive.length) zipFail('invalid')
  const compressed = archive.subarray(dataStart, dataStart + entry.compressedSize)
  const data =
    entry.method === 0
      ? Buffer.from(compressed)
      : inflateRawSync(compressed, { maxOutputLength: MAX_PROJECT_ZIP_UNCOMPRESSED })
  if (data.length !== entry.uncompressedSize || crc32(data) !== entry.crc) zipFail('invalid')
  return data
}

function directoryRangeOf(archive: Buffer): {
  count: number
  directoryOffset: number
  directorySize: number
} {
  if (archive.length > MAX_PROJECT_ZIP_BYTES) zipFail('too_large')
  if (archive.length < EOCD_SIZE) zipFail('invalid')
  const eocd = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0 || eocd + EOCD_SIZE > archive.length) zipFail('invalid')
  const count = archive.readUInt16LE(eocd + 10)
  const directorySize = archive.readUInt32LE(eocd + 12)
  const directoryOffset = archive.readUInt32LE(eocd + 16)
  if (count === 0xffff || directoryOffset + directorySize > eocd) zipFail('invalid')
  if (count > MAX_PROJECT_ZIP_ENTRIES) zipFail('invalid')
  return { count, directoryOffset, directorySize }
}

export function readProjectZip(archive: Buffer): Map<string, Buffer> {
  const range = directoryRangeOf(archive)
  const members = new Map<string, Buffer>()
  let cursor = range.directoryOffset
  let total = 0
  for (let index = 0; index < range.count; index += 1) {
    if (cursor + CENTRAL_HEADER > range.directoryOffset + range.directorySize) zipFail('invalid')
    const record = centralEntryAt(archive, cursor)
    cursor = record.nextCursor
    const { entry } = record
    if (!safeZipName(entry.name) || members.has(entry.name)) zipFail('invalid')
    const data = payloadOf(archive, entry)
    total += data.length
    if (total > MAX_PROJECT_ZIP_UNCOMPRESSED) zipFail('too_large')
    members.set(entry.name, data)
  }
  return members
}
