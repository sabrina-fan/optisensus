import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { PersonalAssetError } from './errors.js'

export const MAX_PACKAGE_BYTES = 512 * 1024
export const MAX_PACKAGE_FILES = 256
const MAX_ENTRIES = 512
const MAX_UNCOMPRESSED = 2 * 1024 * 1024
const LOCAL_HEADER = 30
const CENTRAL_HEADER = 46
const EOCD_SIZE = 22

type ZipEntry = { name: string; bytes: Buffer }
type WrittenEntry = { name: string; bytes: Buffer; compressed: Buffer; crc: number }

function invalidPackage(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_PACKAGE_INVALID')
}

function tooLarge(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_PACKAGE_TOO_LARGE')
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function findEnd(archive: Buffer): number {
  if (archive.length < EOCD_SIZE) invalidPackage()
  const signature = Buffer.from([0x50, 0x4b, 0x05, 0x06])
  const minimum = Math.max(0, archive.length - EOCD_SIZE - 0xffff)
  const offset = archive.lastIndexOf(signature)
  if (offset < minimum || offset + EOCD_SIZE > archive.length) invalidPackage()
  if (offset + EOCD_SIZE + archive.readUInt16LE(offset + 20) > archive.length) invalidPackage()
  return offset
}

function safeMemberName(name: string): boolean {
  if (name.length === 0 || name.length > 300 || name.includes('\0') || name.includes('\\')) return false
  if (name.startsWith('/')) return false
  return name.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..')
}

function decodeName(bytes: Buffer): string {
  let name: string
  try {
    name = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    invalidPackage()
  }
  if (!safeMemberName(name)) invalidPackage()
  return name
}

function zip64Marker(entry: { compressed: number; uncompressed: number; extra: Buffer }): boolean {
  if (entry.compressed === 0xffffffff || entry.uncompressed === 0xffffffff) return true
  let cursor = 0
  while (cursor + 4 <= entry.extra.length) {
    const id = entry.extra.readUInt16LE(cursor)
    const length = entry.extra.readUInt16LE(cursor + 2)
    if (id === 0x0001) return true
    cursor += 4 + length
  }
  return false
}

type CentralEntry = {
  flags: number
  method: number
  crc: number
  compressed: number
  uncompressed: number
  localOffset: number
  name: string
}

function readCentral(archive: Buffer, cursor: number, end: number): { entry: CentralEntry; next: number } {
  if (cursor + CENTRAL_HEADER > end || archive.readUInt32LE(cursor) !== 0x02014b50) invalidPackage()
  const flags = archive.readUInt16LE(cursor + 8)
  const method = archive.readUInt16LE(cursor + 10)
  const crc = archive.readUInt32LE(cursor + 16)
  const compressed = archive.readUInt32LE(cursor + 20)
  const uncompressed = archive.readUInt32LE(cursor + 24)
  const nameLength = archive.readUInt16LE(cursor + 28)
  const extraLength = archive.readUInt16LE(cursor + 30)
  const commentLength = archive.readUInt16LE(cursor + 32)
  const nameStart = cursor + CENTRAL_HEADER
  const extraStart = nameStart + nameLength
  const next = extraStart + extraLength + commentLength
  if (next > end) invalidPackage()
  if ((flags & 0x1) !== 0 || (method !== 0 && method !== 8)) invalidPackage()
  const extra = archive.subarray(extraStart, extraStart + extraLength)
  if (zip64Marker({ compressed, uncompressed, extra }) || uncompressed > MAX_UNCOMPRESSED) tooLarge()
  const name = decodeName(archive.subarray(nameStart, extraStart))
  return {
    entry: {
      flags,
      method,
      crc,
      compressed,
      uncompressed,
      localOffset: archive.readUInt32LE(cursor + 42),
      name,
    },
    next,
  }
}

function localPayloadRange(archive: Buffer, entry: CentralEntry): { start: number; end: number } {
  const offset = entry.localOffset
  if (offset + LOCAL_HEADER > archive.length || archive.readUInt32LE(offset) !== 0x04034b50) {
    invalidPackage()
  }
  const localFlags = archive.readUInt16LE(offset + 6)
  const localMethod = archive.readUInt16LE(offset + 8)
  const nameLength = archive.readUInt16LE(offset + 26)
  const extraLength = archive.readUInt16LE(offset + 28)
  const nameStart = offset + LOCAL_HEADER
  const dataStart = nameStart + nameLength + extraLength
  if ((localFlags & 0x1) !== 0 || localMethod !== entry.method) invalidPackage()
  if (dataStart + entry.compressed > archive.length) invalidPackage()
  const expectedName = Buffer.from(entry.name, 'utf8')
  if (!archive.subarray(nameStart, nameStart + nameLength).equals(expectedName)) invalidPackage()
  return { start: dataStart, end: dataStart + entry.compressed }
}

function decompressMember(compressed: Buffer, method: number): Buffer {
  if (method === 0) return Buffer.from(compressed)
  try {
    return inflateRawSync(compressed, { maxOutputLength: MAX_UNCOMPRESSED })
  } catch {
    invalidPackage()
  }
}

function extractMember(archive: Buffer, entry: CentralEntry): Buffer {
  const range = localPayloadRange(archive, entry)
  const data = decompressMember(archive.subarray(range.start, range.end), entry.method)
  if (data.length !== entry.uncompressed || crc32(data) !== entry.crc) invalidPackage()
  return data
}

function readDirectoryBounds(
  archive: Buffer,
  eocd: number,
): {
  entries: number
  offset: number
  size: number
} {
  if (archive.readUInt16LE(eocd + 4) !== 0 || archive.readUInt16LE(eocd + 6) !== 0) invalidPackage()
  const entries = archive.readUInt16LE(eocd + 10)
  const diskEntries = archive.readUInt16LE(eocd + 8)
  const size = archive.readUInt32LE(eocd + 12)
  const offset = archive.readUInt32LE(eocd + 16)
  if (entries !== diskEntries || entries === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    invalidPackage()
  }
  if (entries > MAX_ENTRIES || offset + size > eocd) invalidPackage()
  return { entries, offset, size }
}

export function readZipEntries(archive: Buffer): Map<string, Buffer> {
  if (!Buffer.isBuffer(archive) || archive.length > MAX_PACKAGE_BYTES) tooLarge()
  const eocd = findEnd(archive)
  const directory = readDirectoryBounds(archive, eocd)
  const directoryEnd = directory.offset + directory.size
  const members = new Map<string, Buffer>()
  let total = 0
  let cursor = directory.offset
  for (let index = 0; index < directory.entries; index += 1) {
    const { entry, next } = readCentral(archive, cursor, directoryEnd)
    cursor = next
    if (entry.name.endsWith('/')) continue
    if (members.has(entry.name)) invalidPackage()
    const data = extractMember(archive, entry)
    total += data.length
    if (total > MAX_UNCOMPRESSED) tooLarge()
    members.set(entry.name, data)
  }
  if (cursor !== directoryEnd) invalidPackage()
  return members
}

function localHeader(entry: WrittenEntry, crc: number): Buffer {
  const name = Buffer.from(entry.name, 'utf8')
  const header = Buffer.alloc(LOCAL_HEADER + name.length)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(0x0800, 6)
  header.writeUInt16LE(8, 8)
  header.writeUInt32LE(crc, 14)
  header.writeUInt32LE(entry.compressed.length, 18)
  header.writeUInt32LE(entry.bytes.length, 22)
  header.writeUInt16LE(name.length, 26)
  name.copy(header, LOCAL_HEADER)
  return Buffer.concat([header, entry.compressed])
}

function centralHeader(entry: WrittenEntry, offset: number, crc: number): Buffer {
  const name = Buffer.from(entry.name, 'utf8')
  const header = Buffer.alloc(CENTRAL_HEADER + name.length)
  header.writeUInt32LE(0x02014b50, 0)
  header.writeUInt16LE((3 << 8) | 20, 4)
  header.writeUInt16LE(20, 6)
  header.writeUInt16LE(0x0800, 8)
  header.writeUInt16LE(8, 10)
  header.writeUInt32LE(crc, 16)
  header.writeUInt32LE(entry.compressed.length, 20)
  header.writeUInt32LE(entry.bytes.length, 24)
  header.writeUInt16LE(name.length, 28)
  header.writeUInt32LE(offset, 42)
  name.copy(header, CENTRAL_HEADER)
  return header
}

export function writeZipEntries(entries: readonly ZipEntry[]): Buffer {
  const prepared: WrittenEntry[] = entries.map((entry) => {
    if (!safeMemberName(entry.name)) invalidPackage()
    const compressed = deflateRawSync(entry.bytes)
    return { name: entry.name, bytes: entry.bytes, compressed, crc: crc32(entry.bytes) }
  })
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of prepared) {
    const local = localHeader(entry, entry.crc)
    locals.push(local)
    centrals.push(centralHeader(entry, offset, entry.crc))
    offset += local.length
  }
  const directory = Buffer.concat(centrals)
  const tail = Buffer.alloc(EOCD_SIZE)
  tail.writeUInt32LE(0x06054b50, 0)
  tail.writeUInt16LE(prepared.length, 8)
  tail.writeUInt16LE(prepared.length, 10)
  tail.writeUInt32LE(directory.length, 12)
  tail.writeUInt32LE(offset, 16)
  const archive = Buffer.concat([...locals, directory, tail])
  if (archive.length > MAX_PACKAGE_BYTES) tooLarge()
  return archive
}
