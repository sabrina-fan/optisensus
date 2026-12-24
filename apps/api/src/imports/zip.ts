import { inflateRawSync } from 'node:zlib'
import { addDamagedMember, addError, type ImportContext } from './context.ts'
import { crc32 } from './crc.ts'
import { relativePathIssue, tryDecodeUtf8 } from './util.ts'

export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024
export const MAX_ARCHIVE_BASE64_CHARS = Math.ceil(MAX_ARCHIVE_BYTES / 3) * 4
const MAX_ENTRIES = 10_000
const MAX_ENTRY_BYTES = 64 * 1024 * 1024
const MAX_TOTAL_UNCOMPRESSED = 192 * 1024 * 1024
const LOCAL_HEADER_SIZE = 30
const CENTRAL_HEADER_SIZE = 46
const EOCD_SIZE = 22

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
  extra: Buffer
}

type RawCentralEntry = Omit<CentralEntry, 'name' | 'extra'> & {
  nameBytes: Buffer
  extra: Buffer
  nameLength: number
  extraLength: number
  commentLength: number
}

type ZipState = {
  seen: Set<string>
  totalUncompressed: number
}

function readUInt16(archive: Buffer, offset: number): number {
  return archive.readUInt16LE(offset)
}

function readUInt32(archive: Buffer, offset: number): number {
  return archive.readUInt32LE(offset)
}

function findEndOfCentralDirectory(archive: Buffer): number {
  if (archive.length < EOCD_SIZE) return -1
  const signature = Buffer.from([0x50, 0x4b, 0x05, 0x06])
  const minimum = Math.max(0, archive.length - EOCD_SIZE - 0xffff)
  const index = archive.lastIndexOf(signature)
  if (index < minimum || index + EOCD_SIZE > archive.length) return -1
  const commentLength = readUInt16(archive, index + 20)
  return index + EOCD_SIZE + commentLength <= archive.length ? index : -1
}

function archiveError(ctx: ImportContext, code: string, message: string): void {
  addError(ctx, code, message, 'archive')
}

function validateEocd(
  archive: Buffer,
  offset: number,
  ctx: ImportContext,
): {
  totalEntries: number
  directoryOffset: number
  directorySize: number
} | null {
  const disk = readUInt16(archive, offset + 4)
  const directoryDisk = readUInt16(archive, offset + 6)
  const entriesOnDisk = readUInt16(archive, offset + 8)
  const totalEntries = readUInt16(archive, offset + 10)
  const directorySize = readUInt32(archive, offset + 12)
  const directoryOffset = readUInt32(archive, offset + 16)
  if (disk !== 0 || directoryDisk !== 0 || entriesOnDisk !== totalEntries) {
    archiveError(ctx, 'ARCHIVE_MULTI_DISK_UNSUPPORTED', '不支持分卷 ZIP 归档')
    return null
  }
  if (
    totalEntries === 0xffff ||
    entriesOnDisk === 0xffff ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff
  ) {
    archiveError(ctx, 'ARCHIVE_ZIP64_UNSUPPORTED', '不支持 ZIP64 归档')
    return null
  }
  const tooMany = totalEntries > MAX_ENTRIES
  return validateDirectoryBounds(archive, ctx, tooMany, { totalEntries, directoryOffset, directorySize })
}

function validateDirectoryBounds(
  archive: Buffer,
  ctx: ImportContext,
  tooMany: boolean,
  eocd: { totalEntries: number; directoryOffset: number; directorySize: number },
): typeof eocd | null {
  if (tooMany) {
    archiveError(ctx, 'ARCHIVE_TOO_MANY_ENTRIES', '归档成员数量超过上限')
    return null
  }
  if (eocd.directoryOffset > archive.length || eocd.directoryOffset + eocd.directorySize > archive.length) {
    archiveError(ctx, 'ARCHIVE_TRUNCATED', 'ZIP 中央目录超出归档范围')
    return null
  }
  return eocd
}

function hasZip64Extra(extra: Buffer): boolean {
  let cursor = 0
  while (cursor + 4 <= extra.length) {
    const id = extra.readUInt16LE(cursor)
    const length = extra.readUInt16LE(cursor + 2)
    if (id === 0x0001) return true
    cursor += 4 + length
  }
  return false
}

function readCentralHeader(archive: Buffer, cursor: number, end: number): RawCentralEntry | null {
  if (cursor + CENTRAL_HEADER_SIZE > end || readUInt32(archive, cursor) !== 0x02014b50) return null
  const nameLength = readUInt16(archive, cursor + 28)
  const extraLength = readUInt16(archive, cursor + 30)
  const commentLength = readUInt16(archive, cursor + 32)
  const nameStart = cursor + CENTRAL_HEADER_SIZE
  const extraStart = nameStart + nameLength
  const recordEnd = extraStart + extraLength + commentLength
  if (recordEnd > end) return null
  return {
    flags: readUInt16(archive, cursor + 8),
    method: readUInt16(archive, cursor + 10),
    crc: readUInt32(archive, cursor + 16),
    compressedSize: readUInt32(archive, cursor + 20),
    uncompressedSize: readUInt32(archive, cursor + 24),
    madeBy: (readUInt16(archive, cursor + 4) >>> 8) & 0xff,
    externalAttrs: readUInt32(archive, cursor + 38),
    localOffset: readUInt32(archive, cursor + 42),
    nameBytes: archive.subarray(nameStart, extraStart),
    extra: archive.subarray(extraStart, extraStart + extraLength),
    nameLength,
    extraLength,
    commentLength,
  }
}

function validateMemberName(name: string): string | null {
  const directory = name.endsWith('/')
  const candidate = directory ? name.slice(0, -1) : name
  if (!candidate) return 'PATH_INVALID'
  return relativePathIssue(candidate)
}

function memberPathIssue(ctx: ImportContext, name: string): boolean {
  const issue = validateMemberName(name)
  if (issue === null) return false
  addDamagedMember(ctx, {
    path: name,
    code: issue,
    message: issue === 'PATH_TRAVERSAL' ? '归档成员路径越界' : '归档成员路径非法',
  })
  return true
}

function entryTypeIssue(entry: CentralEntry): { code: string; message: string } | null {
  if ((entry.flags & 0x0001) !== 0 || (entry.flags & 0x0040) !== 0 || (entry.flags & 0x2000) !== 0) {
    return { code: 'ENCRYPTED_MEMBER', message: '不支持加密的归档成员' }
  }
  if (entry.madeBy === 3 || entry.madeBy === 19) {
    const fileType = (entry.externalAttrs >>> 16) & 0o170000
    if (fileType === 0o120000) return { code: 'SYMLINK_MEMBER', message: '归档成员不能是符号链接' }
    if (fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000) {
      return { code: 'SPECIAL_MEMBER', message: '归档成员不能是特殊文件' }
    }
  }
  return null
}

function validateEntryMetadata(ctx: ImportContext, entry: CentralEntry, state: ZipState): boolean {
  if (
    hasZip64Extra(entry.extra) ||
    entry.compressedSize === 0xffffffff ||
    entry.uncompressedSize === 0xffffffff
  ) {
    addDamagedMember(ctx, { path: entry.name, code: 'ZIP64_UNSUPPORTED', message: '不支持 ZIP64 成员' })
    return false
  }
  if (entry.method !== 0 && entry.method !== 8) {
    addDamagedMember(ctx, { path: entry.name, code: 'UNSUPPORTED_COMPRESSION', message: '不支持该压缩方式' })
    return false
  }
  if (entry.uncompressedSize > MAX_ENTRY_BYTES) {
    addDamagedMember(ctx, { path: entry.name, code: 'MEMBER_TOO_LARGE', message: '归档成员超过大小上限' })
    return false
  }
  if (state.totalUncompressed + entry.uncompressedSize > MAX_TOTAL_UNCOMPRESSED) {
    addDamagedMember(ctx, {
      path: entry.name,
      code: 'ARCHIVE_TOO_LARGE_UNCOMPRESSED',
      message: '归档解压总量超过上限',
    })
    return false
  }
  return true
}

function extractPayload(
  archive: Buffer,
  entry: CentralEntry,
): { data?: Buffer; code?: string; message?: string } {
  const offset = entry.localOffset
  if (offset + LOCAL_HEADER_SIZE > archive.length) {
    return { code: 'MEMBER_TRUNCATED', message: '成员本地文件头超出归档范围' }
  }
  if (readUInt32(archive, offset) !== 0x04034b50) {
    return { code: 'MEMBER_HEADER_INVALID', message: '成员本地文件头无效' }
  }
  const localFlags = readUInt16(archive, offset + 6)
  if ((localFlags & 0x0001) !== 0 || (localFlags & 0x0040) !== 0 || (localFlags & 0x2000) !== 0) {
    return { code: 'ENCRYPTED_MEMBER', message: '不支持加密的归档成员' }
  }
  const localMethod = readUInt16(archive, offset + 8)
  const nameLength = readUInt16(archive, offset + 26)
  const extraLength = readUInt16(archive, offset + 28)
  const nameStart = offset + LOCAL_HEADER_SIZE
  const dataStart = nameStart + nameLength + extraLength
  if (localMethod !== entry.method || dataStart + entry.compressedSize > archive.length) {
    return { code: 'MEMBER_HEADER_MISMATCH', message: '成员本地文件头与中央目录不一致' }
  }
  if (!archive.subarray(nameStart, nameStart + nameLength).equals(Buffer.from(entry.name, 'utf8'))) {
    return { code: 'MEMBER_HEADER_MISMATCH', message: '成员名称与中央目录不一致' }
  }
  const compressed = archive.subarray(dataStart, dataStart + entry.compressedSize)
  return decodeEntryPayload(entry, compressed)
}

function decodeEntryPayload(
  entry: CentralEntry,
  compressed: Buffer,
): { data?: Buffer; code?: string; message?: string } {
  let data: Buffer
  if (entry.method === 0) {
    data = compressed
  } else {
    try {
      data = inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_BYTES })
    } catch {
      return { code: 'MEMBER_INFLATE_FAILED', message: '成员解压缩失败' }
    }
  }
  if (data.length !== entry.uncompressedSize) {
    return { code: 'MEMBER_SIZE_MISMATCH', message: '成员实际大小与声明不一致' }
  }
  if (crc32(data) !== entry.crc) {
    return { code: 'MEMBER_CRC_MISMATCH', message: '成员 CRC 校验失败' }
  }
  return { data }
}

function processEntry(
  archive: Buffer,
  ctx: ImportContext,
  state: ZipState,
  raw: RawCentralEntry,
): number | null {
  const cursorLength = CENTRAL_HEADER_SIZE + raw.nameLength + raw.extraLength + raw.commentLength
  const name = tryDecodeUtf8(raw.nameBytes)
  if (name === undefined) {
    addDamagedMember(ctx, {
      path: `<invalid-${raw.localOffset}>`,
      code: 'MEMBER_NAME_INVALID',
      message: '成员名称不是有效 UTF-8',
    })
    return cursorLength
  }
  if (memberPathIssue(ctx, name)) return cursorLength
  if (state.seen.has(name)) {
    addDamagedMember(ctx, { path: name, code: 'DUPLICATE_MEMBER', message: '归档中存在重复成员' })
    return cursorLength
  }
  state.seen.add(name)
  const entry: CentralEntry = { ...raw, name }
  const typeIssue = entryTypeIssue(entry)
  if (typeIssue !== null) {
    addDamagedMember(ctx, { path: name, ...typeIssue })
    return cursorLength
  }
  if (name.endsWith('/')) return cursorLength
  if (!validateEntryMetadata(ctx, entry, state)) return cursorLength
  const extracted = extractPayload(archive, entry)
  if (extracted.data === undefined) {
    addDamagedMember(ctx, {
      path: name,
      code: extracted.code ?? 'MEMBER_INVALID',
      message: extracted.message ?? '归档成员无效',
    })
    return cursorLength
  }
  state.totalUncompressed += extracted.data.length
  ctx.members.set(name, extracted.data)
  return cursorLength
}

export function readZipArchive(archive: Buffer, ctx: ImportContext): Map<string, Buffer> {
  if (archive.length > MAX_ARCHIVE_BYTES) {
    archiveError(ctx, 'ARCHIVE_TOO_LARGE', '归档文件超过大小上限')
    return ctx.members
  }
  const eocdOffset = findEndOfCentralDirectory(archive)
  if (eocdOffset < 0) {
    archiveError(ctx, 'ARCHIVE_TRUNCATED', '归档不是完整的 ZIP 包')
    return ctx.members
  }
  const directory = validateEocd(archive, eocdOffset, ctx)
  if (directory === null) return ctx.members
  const state: ZipState = { seen: new Set(), totalUncompressed: 0 }
  const directoryEnd = directory.directoryOffset + directory.directorySize
  let cursor = directory.directoryOffset
  for (let index = 0; index < directory.totalEntries; index += 1) {
    const raw = readCentralHeader(archive, cursor, directoryEnd)
    if (raw === null) {
      archiveError(ctx, 'ARCHIVE_CENTRAL_DIRECTORY_CORRUPT', 'ZIP 中央目录损坏')
      break
    }
    cursor += processEntry(archive, ctx, state, raw) ?? 0
  }
  return ctx.members
}
