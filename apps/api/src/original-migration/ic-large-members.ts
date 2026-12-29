import { readVerifiedSourceFile } from './catalog.ts'
import { crc32, inflateRawSync } from 'node:zlib'
import { MAX_CANVAS_ARCHIVE_BYTES } from '../canvas-archive-zip.ts'
import type { CatalogFile } from './catalog-types.ts'

type Member = { offset: number; bytes: number; compressed: number; method: number; crc: number }

function invalid(): never {
  throw Object.assign(new Error(), { code: 'IC_LARGE_INVALID_DIRECTORY' })
}

// 只从同一份已核验的原件字节按项目解压，避免再次打开路径读取被替换的文件。
function directoryOf(file: Buffer) {
  const tail = file.subarray(-22)
  const length = tail.readUInt32LE(12)
  const start = tail.readUInt32LE(16)
  if (tail.readUInt32LE(0) !== 0x06054b50 || start + length !== file.length - 22 || length > 8 * 1024 * 1024)
    invalid()
  const directory = file.subarray(start, start + length)
  return { directory, start, count: tail.readUInt16LE(10) }
}

function indexOf(file: Buffer) {
  const { directory, start, count } = directoryOf(file)
  const members = new Map<string, Member>()
  let pos = 0
  for (let i = 0; i < count; i++) {
    const entry = directory.subarray(pos)
    if (entry.readUInt32LE(0) !== 0x02014b50) invalid()
    const nameLength = entry.readUInt16LE(28)
    const name = entry.subarray(46, 46 + nameLength).toString('utf8')
    pos += 46 + nameLength + entry.readUInt16LE(30) + entry.readUInt16LE(32)
    if (members.has(name)) invalid()
    if (!name.endsWith('/')) members.set(name, readEntry(file, entry, name, start))
  }
  if (pos !== directory.length) invalid()
  return members
}

function readEntry(file: Buffer, entry: Buffer, name: string, start: number): Member {
  const local = entry.readUInt32LE(42)
  const nameLength = entry.readUInt16LE(28)
  const header = file.subarray(local, local + 30 + nameLength)
  const offset = local + 30 + nameLength + header.readUInt16LE(28)
  const compressed = entry.readUInt32LE(20)
  const method = entry.readUInt16LE(10)
  if (
    header.readUInt32LE(0) !== 0x04034b50 ||
    header.readUInt16LE(26) !== nameLength ||
    header.subarray(30).toString('utf8') !== name ||
    offset + compressed > start ||
    header.readUInt16LE(8) !== method ||
    ![0, 8].includes(method) ||
    header.readUInt16LE(6) !== entry.readUInt16LE(8)
  )
    invalid()
  return { offset, compressed, bytes: entry.readUInt32LE(24), crc: entry.readUInt32LE(16), method }
}

export async function readLargeArchive(source: CatalogFile): Promise<LargeArchive> {
  const file = await readVerifiedSourceFile(source)
  return {
    members: indexOf(file),
    read({ offset, compressed, bytes, method, crc }) {
      if (bytes > MAX_CANVAS_ARCHIVE_BYTES || compressed > MAX_CANVAS_ARCHIVE_BYTES) invalid()
      const data = file.subarray(offset, offset + compressed)
      const value = method === 0 ? data : inflateRawSync(data, { maxOutputLength: Math.max(1, bytes) })
      if (value.length !== bytes || crc32(value) !== crc) invalid()
      return value
    },
  }
}
export type LargeArchive = { members: ReadonlyMap<string, Member>; read: (member: Member) => Buffer }
