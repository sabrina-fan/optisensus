import { inflateRawSync } from 'node:zlib'
import { crc32 } from '../imports/crc.ts'

const MAX_ENTRIES = 10_000
const MAX_MEMBER_BYTES = 512 * 1024 * 1024
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024
const CENTRAL_HEADER = 46
const LOCAL_HEADER = 30
const EOCD = 22

type CentralEntry = {
  flags: number
  method: number
  crc: number
  compressedSize: number
  uncompressedSize: number
  madeBy: number
  externalAttrs: number
  localOffset: number
  name: string
}

export class ZipReadError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'ZipReadError'
  }
}

function fail(code: string): never {
  throw new ZipReadError(code)
}

function findEocd(archive: Buffer): number {
  if (archive.length < EOCD) fail('ARCHIVE_TRUNCATED')
  const signature = Buffer.from([0x50, 0x4b, 0x05, 0x06])
  const minimum = Math.max(0, archive.length - EOCD - 0xffff)
  const offset = archive.lastIndexOf(signature)
  if (offset < minimum || offset + EOCD > archive.length) fail('ARCHIVE_TRUNCATED')
  if (offset + EOCD + archive.readUInt16LE(offset + 20) > archive.length) fail('ARCHIVE_TRUNCATED')
  return offset
}

function directoryOf(archive: Buffer): {
  entries: number
  offset: number
  size: number
} {
  const eocd = findEocd(archive)
  const disk = archive.readUInt16LE(eocd + 4)
  const directoryDisk = archive.readUInt16LE(eocd + 6)
  const onDisk = archive.readUInt16LE(eocd + 8)
  const entries = archive.readUInt16LE(eocd + 10)
  const size = archive.readUInt32LE(eocd + 12)
  const offset = archive.readUInt32LE(eocd + 16)
  if (disk !== 0 || directoryDisk !== 0 || onDisk !== entries) fail('ARCHIVE_MULTI_DISK')
  if (entries === 0xffff || size === 0xffffffff || offset === 0xffffffff) fail('ARCHIVE_ZIP64')
  if (entries > MAX_ENTRIES) fail('ARCHIVE_TOO_MANY_ENTRIES')
  if (offset + size > archive.length) fail('ARCHIVE_CENTRAL_DIRECTORY_CORRUPT')
  return { entries, offset, size }
}

function validName(name: string): boolean {
  if (name.length === 0 || name.includes('\u0000') || name.includes('\\')) return false
  if (name.startsWith('/') || /^[A-Za-z]:/u.test(name)) return false
  return name.split('/').every((segment) => segment !== '..' && segment !== '.')
}

function decodeName(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return fail('ARCHIVE_NAME_INVALID')
  }
}

function entryOf(archive: Buffer, cursor: number, end: number): CentralEntry {
  if (cursor + CENTRAL_HEADER > end || archive.readUInt32LE(cursor) !== 0x02014b50) {
    fail('ARCHIVE_CENTRAL_DIRECTORY_CORRUPT')
  }
  const nameLength = archive.readUInt16LE(cursor + 28)
  const extraLength = archive.readUInt16LE(cursor + 30)
  const commentLength = archive.readUInt16LE(cursor + 32)
  const nameStart = cursor + CENTRAL_HEADER
  const recordEnd = nameStart + nameLength + extraLength + commentLength
  if (recordEnd > end) fail('ARCHIVE_CENTRAL_DIRECTORY_CORRUPT')
  return {
    flags: archive.readUInt16LE(cursor + 8),
    method: archive.readUInt16LE(cursor + 10),
    crc: archive.readUInt32LE(cursor + 16),
    compressedSize: archive.readUInt32LE(cursor + 20),
    uncompressedSize: archive.readUInt32LE(cursor + 24),
    madeBy: (archive.readUInt16LE(cursor + 4) >>> 8) & 0xff,
    externalAttrs: archive.readUInt32LE(cursor + 38),
    localOffset: archive.readUInt32LE(cursor + 42),
    name: decodeName(archive.subarray(nameStart, nameStart + nameLength)),
  }
}

// ZIP general purpose flags: encrypted data, strong encryption, masked local headers.
const ENCRYPTION_FLAGS = 0x0001 | 0x0040 | 0x2000

function validateEntry(entry: CentralEntry): void {
  if (!validName(entry.name)) fail('ARCHIVE_MEMBER_PATH_INVALID')
  if ((entry.flags & ENCRYPTION_FLAGS) !== 0) {
    fail('ARCHIVE_MEMBER_ENCRYPTED')
  }
  if (entry.madeBy === 3 || entry.madeBy === 19) {
    const type = (entry.externalAttrs >>> 16) & 0o170000
    if (type === 0o120000) fail('ARCHIVE_MEMBER_SYMLINK')
    if (type !== 0 && type !== 0o100000 && type !== 0o040000) fail('ARCHIVE_MEMBER_SPECIAL')
  }
  if (entry.uncompressedSize > MAX_MEMBER_BYTES) fail('ARCHIVE_MEMBER_TOO_LARGE')
}

function extract(archive: Buffer, entry: CentralEntry): Buffer {
  if (entry.localOffset + LOCAL_HEADER > archive.length) fail('ARCHIVE_MEMBER_TRUNCATED')
  if (archive.readUInt32LE(entry.localOffset) !== 0x04034b50) fail('ARCHIVE_MEMBER_TRUNCATED')
  const nameLength = archive.readUInt16LE(entry.localOffset + 26)
  const extraLength = archive.readUInt16LE(entry.localOffset + 28)
  const start = entry.localOffset + LOCAL_HEADER + nameLength + extraLength
  const end = start + entry.compressedSize
  if (end > archive.length) fail('ARCHIVE_MEMBER_TRUNCATED')
  const compressed = archive.subarray(start, end)
  let data: Buffer
  if (entry.method === 0) {
    data = Buffer.from(compressed)
  } else if (entry.method === 8) {
    try {
      data = inflateRawSync(compressed, { maxOutputLength: MAX_MEMBER_BYTES })
    } catch {
      return fail('ARCHIVE_MEMBER_INFLATE_FAILED')
    }
  } else {
    return fail('ARCHIVE_COMPRESSION_UNSUPPORTED')
  }
  if (data.byteLength !== entry.uncompressedSize) fail('ARCHIVE_MEMBER_SIZE_MISMATCH')
  if (crc32(data) !== entry.crc) fail('ARCHIVE_MEMBER_CRC_MISMATCH')
  return data
}

export function readZip(archive: Buffer): Map<string, Buffer> {
  const directory = directoryOf(archive)
  const result = new Map<string, Buffer>()
  let cursor = directory.offset
  const end = directory.offset + directory.size
  let total = 0
  for (let index = 0; index < directory.entries; index += 1) {
    const entry = entryOf(archive, cursor, end)
    const nameLength = archive.readUInt16LE(cursor + 28)
    const extraLength = archive.readUInt16LE(cursor + 30)
    const commentLength = archive.readUInt16LE(cursor + 32)
    cursor += CENTRAL_HEADER + nameLength + extraLength + commentLength
    validateEntry(entry)
    if (entry.name.endsWith('/')) continue
    if (result.has(entry.name)) fail('ARCHIVE_MEMBER_DUPLICATE')
    const data = extract(archive, entry)
    total += data.byteLength
    if (total > MAX_TOTAL_BYTES) fail('ARCHIVE_EXPANSION_TOO_LARGE')
    result.set(entry.name, data)
  }
  return result
}
