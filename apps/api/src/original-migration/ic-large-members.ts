import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { crc32, inflateRawSync } from 'node:zlib'
import { MAX_CANVAS_ARCHIVE_BYTES } from '../canvas-archive-zip.ts'
import type { CatalogFile } from './catalog-types.ts'

type Member = { offset: number; bytes: number; compressed: number; method: number; crc: number }

function invalid(): never {
  throw Object.assign(new Error(), { code: 'IC_LARGE_INVALID_DIRECTORY' })
}

async function range(file: FileHandle, offset: number, size: number) {
  const buffer = Buffer.alloc(size)
  let done = 0
  while (done < size) {
    const { bytesRead } = await file.read(buffer, done, size - done, offset + done)
    if (!bytesRead) invalid()
    done += bytesRead
  }
  return buffer
}

// catalog 已核准路径、类型、凭据与 CRC。校验同一文件描述符的摘要，按中央目录只读当前项目。
async function directoryOf(file: FileHandle, source: CatalogFile) {
  const stat = await file.stat()
  if (!stat.isFile() || stat.size !== source.bytes) invalid()
  const hash = createHash('sha256')
  for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk)
  if (hash.digest('hex') !== source.digest) invalid()
  const tail = await range(file, source.bytes - 22, 22)
  const length = tail.readUInt32LE(12)
  const start = tail.readUInt32LE(16)
  if (tail.readUInt32LE(0) !== 0x06054b50 || start + length !== source.bytes - 22 || length > 8 * 1024 * 1024)
    invalid()
  const directory = await range(file, start, length)
  return { directory, start, count: tail.readUInt16LE(10) }
}

async function indexOf(file: FileHandle, source: CatalogFile) {
  const { directory, start, count } = await directoryOf(file, source)
  const members = new Map<string, Member>()
  let pos = 0
  for (let i = 0; i < count; i++) {
    const entry = directory.subarray(pos)
    if (entry.readUInt32LE(0) !== 0x02014b50) invalid()
    const nameLength = entry.readUInt16LE(28)
    const name = entry.subarray(46, 46 + nameLength).toString('utf8')
    pos += 46 + nameLength + entry.readUInt16LE(30) + entry.readUInt16LE(32)
    if (members.has(name)) invalid()
    if (!name.endsWith('/')) members.set(name, await readEntry(file, entry, name, start))
  }
  if (pos !== directory.length) invalid()
  return members
}

async function readEntry(file: FileHandle, entry: Buffer, name: string, start: number): Promise<Member> {
  const local = entry.readUInt32LE(42)
  const nameLength = entry.readUInt16LE(28)
  const header = await range(file, local, 30 + nameLength)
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

export async function withLargeArchive<T>(source: CatalogFile, use: (archive: LargeArchive) => Promise<T>) {
  const file = await open(
    source.absolutePath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )
  try {
    const members = await indexOf(file, source)
    return await use({
      members,
      async read(member) {
        const { offset, compressed, bytes, method, crc } = member
        if (bytes > MAX_CANVAS_ARCHIVE_BYTES || compressed > MAX_CANVAS_ARCHIVE_BYTES) invalid()
        const data = await range(file, offset, compressed)
        const value = method === 0 ? data : inflateRawSync(data, { maxOutputLength: Math.max(1, bytes) })
        if (value.length !== bytes || crc32(value) !== crc) invalid()
        return value
      },
    })
  } finally {
    await file.close()
  }
}
export type LargeArchive = { members: ReadonlyMap<string, Member>; read: (member: Member) => Promise<Buffer> }
