import { deflateRawSync } from 'node:zlib'

export type ZipEntrySpec = {
  name: string
  data?: Buffer | string
  method?: 0 | 8
  versionMadeBy?: number
  externalAttrs?: number
  flags?: number
  corruptCrc?: boolean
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

function payloadOf(entry: ZipEntrySpec): Buffer {
  return typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf8') : (entry.data ?? Buffer.alloc(0))
}

function flagsOf(entry: ZipEntrySpec): number {
  if (entry.flags !== undefined) return entry.flags
  return /[^\x20-\x7e]/u.test(entry.name) ? 0x0800 : 0
}

type PreparedEntry = {
  spec: ZipEntrySpec
  name: Buffer
  raw: Buffer
  compressed: Buffer
  crc: number
  flags: number
  method: number
}

function prepareEntry(spec: ZipEntrySpec): PreparedEntry {
  const name = Buffer.from(spec.name, 'utf8')
  const raw = payloadOf(spec)
  const method = spec.method ?? 0
  const compressed = method === 8 ? deflateRawSync(raw) : raw
  const actualCrc = crc32(raw)
  return {
    spec,
    name,
    raw,
    compressed,
    crc: spec.corruptCrc ? (actualCrc ^ 0xffffffff) >>> 0 : actualCrc,
    flags: flagsOf(spec),
    method,
  }
}

function localHeader(entry: PreparedEntry): Buffer {
  const header = Buffer.alloc(30 + entry.name.length)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(entry.flags, 6)
  header.writeUInt16LE(entry.method, 8)
  header.writeUInt32LE(entry.crc, 14)
  header.writeUInt32LE(entry.compressed.length, 18)
  header.writeUInt32LE(entry.raw.length, 22)
  header.writeUInt16LE(entry.name.length, 26)
  entry.name.copy(header, 30)
  return Buffer.concat([header, entry.compressed])
}

function centralHeader(entry: PreparedEntry, offset: number): Buffer {
  const header = Buffer.alloc(46 + entry.name.length)
  const madeBy = entry.spec.versionMadeBy ?? (3 << 8) | 20
  const external = entry.spec.externalAttrs ?? 0
  header.writeUInt32LE(0x02014b50, 0)
  header.writeUInt16LE(madeBy, 4)
  header.writeUInt16LE(20, 6)
  header.writeUInt16LE(entry.flags, 8)
  header.writeUInt16LE(entry.method, 10)
  header.writeUInt32LE(entry.crc, 16)
  header.writeUInt32LE(entry.compressed.length, 20)
  header.writeUInt32LE(entry.raw.length, 24)
  header.writeUInt16LE(entry.name.length, 28)
  header.writeUInt32LE(external >>> 0, 38)
  header.writeUInt32LE(offset, 42)
  entry.name.copy(header, 46)
  return header
}

function eocd(entries: number, cdSize: number, cdOffset: number): Buffer {
  const tail = Buffer.alloc(22)
  tail.writeUInt32LE(0x06054b50, 0)
  tail.writeUInt16LE(entries, 8)
  tail.writeUInt16LE(entries, 10)
  tail.writeUInt32LE(cdSize, 12)
  tail.writeUInt32LE(cdOffset, 16)
  return tail
}

export function buildZip(specs: readonly ZipEntrySpec[]): Buffer {
  const prepared = specs.map(prepareEntry)
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of prepared) {
    const local = localHeader(entry)
    locals.push(local)
    centrals.push(centralHeader(entry, offset))
    offset += local.length
  }
  const directory = Buffer.concat(centrals)
  return Buffer.concat([...locals, directory, eocd(prepared.length, directory.length, offset)])
}

export function symlinkEntry(name: string, target: string): ZipEntrySpec {
  return {
    name,
    data: target,
    method: 0,
    versionMadeBy: (3 << 8) | 20,
    externalAttrs: ((0o120777 << 16) | 0o777) >>> 0,
  }
}
