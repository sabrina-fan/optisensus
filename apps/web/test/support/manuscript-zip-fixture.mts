const encoder = new TextEncoder()

function u16(value: number): Uint8Array {
  const bytes = new Uint8Array(2)
  new DataView(bytes.buffer).setUint16(0, value, true)
  return bytes
}

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value, true)
  return bytes
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export type ZipFixtureEntry = {
  name: string
  data: Uint8Array
  deflate?: boolean
  crcOverride?: number
  uncompressedSizeOverride?: number
  flags?: number
  methodOverride?: number
}

type BuiltEntry = {
  name: Uint8Array
  method: number
  flags: number
  crc: number
  compressed: Uint8Array
  uncompressedSize: number
}

async function entryBytesOf(entry: ZipFixtureEntry): Promise<BuiltEntry> {
  return {
    name: encoder.encode(entry.name),
    method: entry.methodOverride ?? (entry.deflate ? 8 : 0),
    flags: entry.flags ?? 0x800,
    crc: entry.crcOverride ?? crc32(entry.data),
    compressed: entry.deflate ? await deflateRaw(entry.data) : entry.data,
    uncompressedSize: entry.uncompressedSizeOverride ?? entry.data.length,
  }
}

function localEntryBytes(entry: BuiltEntry): Uint8Array {
  return concat([
    u32(0x04034b50),
    u16(20),
    u16(entry.flags),
    u16(entry.method),
    u16(0),
    u16(0),
    u32(entry.crc),
    u32(entry.compressed.length),
    u32(entry.uncompressedSize),
    u16(entry.name.length),
    u16(0),
    entry.name,
    entry.compressed,
  ])
}

function centralEntryBytes(entry: BuiltEntry, offset: number): Uint8Array {
  return concat([
    u32(0x02014b50),
    u16(20),
    u16(20),
    u16(entry.flags),
    u16(entry.method),
    u16(0),
    u16(0),
    u32(entry.crc),
    u32(entry.compressed.length),
    u32(entry.uncompressedSize),
    u16(entry.name.length),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32(0),
    u32(offset),
    entry.name,
  ])
}

export async function buildZip(entries: readonly ZipFixtureEntry[]): Promise<Uint8Array> {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const built = await entryBytesOf(entry)
    const local = localEntryBytes(built)
    localParts.push(local)
    centralParts.push(centralEntryBytes(built, offset))
    offset += local.length
  }
  const centralBytes = concat(centralParts)
  const localBytes = concat(localParts)
  const eocd = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralBytes.length),
    u32(localBytes.length),
    u16(0),
  ])
  return concat([localBytes, centralBytes, eocd])
}

export function documentXml(paragraphs: readonly string[]): string {
  const body = paragraphs.map((paragraph) => `<w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
}

export async function docxBytes(xml: string, options: { deflate?: boolean } = {}): Promise<Uint8Array> {
  return buildZip([
    { name: 'word/document.xml', data: encoder.encode(xml), ...(options.deflate ? { deflate: true } : {}) },
  ])
}
