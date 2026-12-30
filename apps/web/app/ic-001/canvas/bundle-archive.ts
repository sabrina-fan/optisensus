import { archive } from './board-zip.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { bundleClient, type BundleResource } from '../../../lib/bundles.ts'
import { sha256Hex } from '../../../lib/canvas-archive-wire.ts'

const maxBytes = 64 * 1024 * 1024
const encoder = new TextEncoder()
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
