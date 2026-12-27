import { asRecord } from '../../../lib/identity-client.ts'
import { bundleClient, type BundleResource } from '../../../lib/bundles.ts'
import { sha256Hex } from '../../../lib/canvas-archive-wire.ts'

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

// Store only. Names are generated below, never taken from the original archive.
function archive(entries: Map<string, Uint8Array<ArrayBuffer>>) {
  const records: BlobPart[] = []
  const directory: BlobPart[] = []
  let offset = 0
  let size = 0
  for (const [name, data] of entries) {
    const label = encoder.encode(name)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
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

function invalid(): never {
  throw new Error('画布或媒体缺失、摘要不符，请刷新资料核对。')
}

export async function boardFile(workspace: string, row: BundleResource) {
  const { files } = row.payload
  const project = asRecord(row.payload.project)
  if (row.kind !== 'ic-canvas' || !project || !Array.isArray(files) || files.length !== row.media.length)
    invalid()
  const now = new Date().toISOString()
  const entries = new Map<string, Uint8Array<ArrayBuffer>>()
  const mapped = []
  let total = 0
  for (const [i, value] of files.entries()) {
    const { f, media } = binding(row, i, value)
    total += media.bytes
    if (total > maxBytes) invalid()
    const { data, ext } = await readMedia(workspace, row, media)
    const path = 'files/' + i + '.' + ext
    entries.set(path, data)
    mapped.push({
      storageKey: f.storageKey,
      path,
      bytes: data.length,
      sha256: media.sha256,
      mimeType: media.contentType,
    })
  }
  const copy = { createdAt: now, updatedAt: now, ...project, title: row.title }
  entries.set(
    'projects.json',
    encoder.encode(
      JSON.stringify({
        app: 'infinite-canvas',
        version: 3,
        exportedAt: now,
        projects: [{ project: copy, files: mapped }],
      }),
    ),
  )
  return archive(entries)
}

function binding(row: BundleResource, i: number, value: unknown) {
  const f = asRecord(value)
  const media = row.media.find((m) => m.key === 'file-' + i)
  if (
    !media ||
    !f ||
    f.sha256 !== media.sha256 ||
    f.bytes !== media.bytes ||
    f.mimeType !== media.contentType
  )
    invalid()
  return { f, media }
}
async function readMedia(workspace: string, row: BundleResource, media: BundleResource['media'][number]) {
  const url = bundleClient(workspace, 'ic').mediaURL(row.id, media.key)
  const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30000) })
  if (!res.ok) invalid()
  const data = new Uint8Array(await res.arrayBuffer())
  if (data.length !== media.bytes || (await sha256Hex(data)) !== media.sha256) invalid()
  const ext = media.contentType.split('/')[1]
  if (!ext || !/^[a-z0-9]+$/u.test(ext)) invalid()
  return { data, ext }
}
