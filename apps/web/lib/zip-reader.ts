export type ZipErrorKind = 'unreadable' | 'too-large'

export class ZipReadError extends Error {
  override readonly name = 'ZipReadError'
  readonly kind: ZipErrorKind

  constructor(kind: ZipErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

type DirectoryInfo = {
  entries: number
  cdOffset: number
  cdSize: number
}

type ZipEntry = {
  name: string
  method: number
  flags: number
  crc32: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
}

type ParsedEntry = { entry: ZipEntry; next: number }

const MAX_ENTRIES = 100_000
const EOCD_SIGNATURE = 0x06054b50
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50
const ZIP64_EOCD_SIGNATURE = 0x06064b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const UTF8_FLAG = 0x800
const ENCRYPTED_FLAG = 0x1

let crcTable: Uint32Array | undefined

function unreadable(): ZipReadError {
  return new ZipReadError('unreadable', '无法读取压缩文档')
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function ensureRange(view: DataView, offset: number, length: number): void {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > view.byteLength
  ) {
    throw unreadable()
  }
}

function u16(view: DataView, offset: number): number {
  ensureRange(view, offset, 2)
  return view.getUint16(offset, true)
}

function u32(view: DataView, offset: number): number {
  ensureRange(view, offset, 4)
  return view.getUint32(offset, true)
}

function u64(view: DataView, offset: number): number {
  ensureRange(view, offset, 8)
  const value = view.getBigUint64(offset, true)
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw unreadable()
  return Number(value)
}

function findEocd(view: DataView): number {
  const minimum = Math.max(0, view.byteLength - 65_557)
  for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1) {
    if (u32(view, offset) !== EOCD_SIGNATURE) continue
    if (offset + 22 + u16(view, offset + 20) === view.byteLength) return offset
  }
  throw unreadable()
}

function zip64Directory(view: DataView, eocdOffset: number): DirectoryInfo | undefined {
  const locatorOffset = eocdOffset - 20
  if (locatorOffset < 0 || u32(view, locatorOffset) !== ZIP64_LOCATOR_SIGNATURE) return undefined
  const diskWithEocd = u32(view, locatorOffset + 4)
  const totalDisks = u32(view, locatorOffset + 16)
  if (diskWithEocd !== 0 || totalDisks !== 1) throw unreadable()
  const zip64Offset = u64(view, locatorOffset + 8)
  ensureRange(view, zip64Offset, 56)
  if (u32(view, zip64Offset) !== ZIP64_EOCD_SIGNATURE) throw unreadable()
  if (u32(view, zip64Offset + 16) !== 0 || u32(view, zip64Offset + 20) !== 0) throw unreadable()
  const entriesDisk = u64(view, zip64Offset + 24)
  const entriesTotal = u64(view, zip64Offset + 32)
  if (entriesDisk !== entriesTotal) throw unreadable()
  return {
    entries: entriesTotal,
    cdSize: u64(view, zip64Offset + 40),
    cdOffset: u64(view, zip64Offset + 48),
  }
}

type RawDirectory = {
  disk: number
  cdDisk: number
  entriesDisk: number
  entriesTotal: number
  cdSize: number
  cdOffset: number
}

function rawDirectoryOf(view: DataView, eocd: number): RawDirectory {
  return {
    disk: u16(view, eocd + 4),
    cdDisk: u16(view, eocd + 6),
    entriesDisk: u16(view, eocd + 8),
    entriesTotal: u16(view, eocd + 10),
    cdSize: u32(view, eocd + 12),
    cdOffset: u32(view, eocd + 16),
  }
}

function needsZip64(directory: RawDirectory): boolean {
  return (
    directory.entriesTotal === 0xffff ||
    directory.entriesDisk === 0xffff ||
    directory.cdSize === 0xffffffff ||
    directory.cdOffset === 0xffffffff
  )
}

function checkedZip64Directory(view: DataView, eocd: number): DirectoryInfo | undefined {
  const zip64 = zip64Directory(view, eocd)
  if (!zip64) return undefined
  ensureRange(view, zip64.cdOffset, zip64.cdSize)
  if (zip64.entries > MAX_ENTRIES) throw unreadable()
  return zip64
}

function assertClassicDirectory(directory: RawDirectory): void {
  if (directory.disk !== 0 || directory.cdDisk !== 0) throw unreadable()
  if (directory.entriesDisk !== directory.entriesTotal) throw unreadable()
  if (directory.entriesTotal > MAX_ENTRIES) throw unreadable()
}

function directoryOf(view: DataView): DirectoryInfo {
  const eocd = findEocd(view)
  const directory = rawDirectoryOf(view, eocd)
  if (needsZip64(directory)) {
    const zip64 = checkedZip64Directory(view, eocd)
    if (zip64) return zip64
  }
  assertClassicDirectory(directory)
  ensureRange(view, directory.cdOffset, directory.cdSize)
  return { entries: directory.entriesTotal, cdSize: directory.cdSize, cdOffset: directory.cdOffset }
}

function decodeName(bytes: Uint8Array, flags: number): string {
  if ((flags & UTF8_FLAG) !== 0) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw unreadable()
    }
  }
  let name = ''
  for (const byte of bytes) name += String.fromCharCode(byte)
  return name
}

function zip64Extra(view: DataView, start: number, length: number): number[] | undefined {
  ensureRange(view, start, length)
  const end = start + length
  let cursor = start
  while (cursor + 4 <= end) {
    const headerId = u16(view, cursor)
    const size = u16(view, cursor + 2)
    cursor += 4
    if (cursor + size > end) break
    if (headerId === 0x0001) {
      const values: number[] = []
      let valueCursor = cursor
      while (valueCursor + 8 <= cursor + size) {
        values.push(u64(view, valueCursor))
        valueCursor += 8
      }
      return values
    }
    cursor += size
  }
  return undefined
}

function assertCompleteSizes(compressed: number, uncompressed: number, localOffset: number): void {
  if (compressed === 0xffffffff) throw unreadable()
  if (uncompressed === 0xffffffff) throw unreadable()
  if (localOffset === 0xffffffff) throw unreadable()
}

function takeZip64(values: readonly number[], cursor: { index: number }): number {
  const value = values[cursor.index]
  cursor.index += 1
  return value ?? Number.NaN
}

function sizesOf(
  view: DataView,
  offset: number,
  nameLength: number,
  extraLength: number,
): { compressed: number; uncompressed: number; localOffset: number } {
  let compressed = u32(view, offset + 20)
  let uncompressed = u32(view, offset + 24)
  let localOffset = u32(view, offset + 42)
  const zip64 = zip64Extra(view, offset + 46 + nameLength, extraLength)
  if (!zip64) {
    assertCompleteSizes(compressed, uncompressed, localOffset)
    return { compressed, uncompressed, localOffset }
  }
  const cursor = { index: 0 }
  if (uncompressed === 0xffffffff) uncompressed = takeZip64(zip64, cursor)
  if (compressed === 0xffffffff) compressed = takeZip64(zip64, cursor)
  if (localOffset === 0xffffffff) localOffset = takeZip64(zip64, cursor)
  return { compressed, uncompressed, localOffset }
}

function parseEntry(bytes: Uint8Array, view: DataView, offset: number, limit: number): ParsedEntry {
  ensureRange(view, offset, 46)
  if (offset + 46 > limit || u32(view, offset) !== CENTRAL_SIGNATURE) throw unreadable()
  const flags = u16(view, offset + 8)
  if ((flags & ENCRYPTED_FLAG) !== 0) throw unreadable()
  const method = u16(view, offset + 10)
  const crc = u32(view, offset + 16)
  const nameLength = u16(view, offset + 28)
  const extraLength = u16(view, offset + 30)
  const commentLength = u16(view, offset + 32)
  const next = offset + 46 + nameLength + extraLength + commentLength
  if (next > limit) throw unreadable()
  ensureRange(view, offset + 46, nameLength + extraLength + commentLength)
  const name = decodeName(bytes.subarray(offset + 46, offset + 46 + nameLength), flags)
  const sizes = sizesOf(view, offset, nameLength, extraLength)
  return {
    next,
    entry: {
      name,
      method,
      flags,
      crc32: crc,
      compressedSize: sizes.compressed,
      uncompressedSize: sizes.uncompressed,
      localHeaderOffset: sizes.localOffset,
    },
  }
}

function findEntry(bytes: Uint8Array, view: DataView, target: string): ZipEntry | undefined {
  const directory = directoryOf(view)
  const limit = directory.cdOffset + directory.cdSize
  let cursor = directory.cdOffset
  for (let index = 0; index < directory.entries; index += 1) {
    const parsed = parseEntry(bytes, view, cursor, limit)
    if (parsed.entry.name === target) return parsed.entry
    cursor = parsed.next
  }
  return undefined
}

function localData(bytes: Uint8Array, view: DataView, entry: ZipEntry): Uint8Array {
  const offset = entry.localHeaderOffset
  ensureRange(view, offset, 30)
  if (u32(view, offset) !== LOCAL_SIGNATURE) throw unreadable()
  const flags = u16(view, offset + 6)
  if ((flags & ENCRYPTED_FLAG) !== 0) throw unreadable()
  if (u16(view, offset + 8) !== entry.method) throw unreadable()
  const nameLength = u16(view, offset + 26)
  const extraLength = u16(view, offset + 28)
  const dataStart = offset + 30 + nameLength + extraLength
  ensureRange(view, dataStart, entry.compressedSize)
  return bytes.subarray(dataStart, dataStart + entry.compressedSize)
}

function tableOfCrc(): Uint32Array {
  if (crcTable) return crcTable
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  crcTable = table
  return table
}

function crc32Of(bytes: Uint8Array): number {
  const table = tableOfCrc()
  let crc = 0xffffffff
  for (const byte of bytes) crc = (table[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function concatChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const result = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  let stream: ReadableStream<Uint8Array>
  try {
    const source = new Blob([new Uint8Array(data)]).stream()
    stream = source.pipeThrough(new DecompressionStream('deflate-raw'))
  } catch {
    throw unreadable()
  }
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      const value = chunk.value
      total += value.length
      if (total > limit) {
        await reader.cancel().catch(() => undefined)
        throw new ZipReadError('too-large', '压缩包成员过大')
      }
      chunks.push(value)
    }
  } catch (error) {
    if (error instanceof ZipReadError) throw error
    throw unreadable()
  }
  return concatChunks(chunks, total)
}

function verifyContent(entry: ZipEntry, content: Uint8Array, maxBytes: number): Uint8Array {
  if (content.length > maxBytes) throw new ZipReadError('too-large', '压缩包成员过大')
  if (content.length !== entry.uncompressedSize || crc32Of(content) !== entry.crc32) throw unreadable()
  return content
}

export async function readZipEntry(
  bytes: Uint8Array,
  entryName: string,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  const view = viewOf(bytes)
  const entry = findEntry(bytes, view, entryName)
  if (!entry) return undefined
  if (entry.uncompressedSize > maxBytes) throw new ZipReadError('too-large', '压缩包成员过大')
  if (entry.method !== 0 && entry.method !== 8) throw unreadable()
  if (entry.compressedSize > maxBytes * 2 + 1024) {
    if (entry.method !== 0) throw new ZipReadError('too-large', '压缩包成员过大')
  }
  const raw = localData(bytes, view, entry)
  if (entry.method === 0) return verifyContent(entry, raw, maxBytes)
  const content = await inflateRaw(raw, maxBytes)
  return verifyContent(entry, content, maxBytes)
}

/** 仅读取中央目录。读取内容时仍需用 readZipEntry 校验大小与 CRC。 */
export function listZipEntries(bytes: Uint8Array, maxEntries: number) {
  const view = viewOf(bytes)
  const directory = directoryOf(view)
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || directory.entries > maxEntries)
    throw new ZipReadError('too-large', '压缩包成员过多')
  const limit = directory.cdOffset + directory.cdSize
  let cursor = directory.cdOffset
  const entries: { name: string; uncompressedSize: number }[] = []
  for (let index = 0; index < directory.entries; index++) {
    const { entry, next } = parseEntry(bytes, view, cursor, limit)
    entries.push({ name: entry.name, uncompressedSize: entry.uncompressedSize })
    cursor = next
  }
  if (cursor !== limit) throw unreadable()
  return entries
}
