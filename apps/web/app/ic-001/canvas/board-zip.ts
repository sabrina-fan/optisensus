const maxBytes = 64 * 1024 * 1024
const encoder = new TextEncoder()
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let v = i
  for (let n = 0; n < 8; n++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0)
  return v >>> 0
})
function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const b of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255]!
  return (crc ^ 0xffffffff) >>> 0
}

// Group titles can supply a single safe basename, never a directory.
export function safeTitle(title: string) {
  const name = title.normalize('NFC').trim()
  if (
    !/^[\p{L}\p{N}_() -][\p{L}\p{N}\p{M}_() .-]{0,69}$/u.test(name) ||
    name.includes('..') ||
    name.endsWith('.') ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name)
  )
    return ''
  return name
}

export function archive(entries: Map<string, Uint8Array<ArrayBuffer>>) {
  if (entries.size > 65535) throw Error('归档文件数量超限')
  const records: BlobPart[] = []
  const directory: BlobPart[] = []
  let offset = 0
  let size = 0
  for (const [name, data] of entries) {
    if (
      !/^(files\/)?[a-z0-9_-]+\.[a-z0-9]+$/iu.test(name) &&
      (!safeTitle(name.slice(0, name.lastIndexOf('.'))) || !/\.[a-z0-9]+$/iu.test(name))
    )
      throw Error('归档路径无效')
    const label = encoder.encode(name)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x800, true)
    local.setUint16(12, 33, true)
    local.setUint32(14, checksum(data), true)
    local.setUint32(18, data.length, true)
    local.setUint32(22, data.length, true)
    local.setUint16(26, label.length, true)
    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4), 6)
    central.setUint32(42, offset, true)
    records.push(local.buffer, label, data)
    directory.push(central.buffer, label)
    offset += 30 + label.length + data.length
    size += 46 + label.length
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.size, true)
  end.setUint16(10, entries.size, true)
  end.setUint32(12, size, true)
  end.setUint32(16, offset, true)
  if (offset + size + 22 > maxBytes) throw new Error('单张画布超过 64 MiB，请按镜头取用。')
  return new File([...records, ...directory, end.buffer], 'canvas.zip', { type: 'application/zip' })
}
