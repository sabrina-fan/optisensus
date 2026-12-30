import { type BundleItem, type Manifest, unsafeContent } from './bundle-policy.ts'
import { validAsset } from './bundle-files.ts'
import { canonicalJson, sha256Hex } from './util.ts'

type ReviewStatus = 'shared' | 'personal' | 'held' | 'excluded' | 'failed'
type ReviewRow = { key: string; status: ReviewStatus; reason: string }

function checkItem(item: BundleItem, targetUserId: string | null): ReviewRow {
  const { key, title, visibility, reason, payload } = item
  if (visibility === 'hold') return { key, status: 'held', reason }
  if (visibility === 'excluded') return { key, status: 'excluded', reason }
  if (visibility === 'personal' && !targetUserId) return { key, status: 'held', reason: 'unbound' }
  if (visibility === 'shared' && item.media.some((m) => m.visibility !== 'shared'))
    return { key, status: 'held', reason: 'mixed' }
  if (unsafeContent({ title, payload })) return { key, status: 'held', reason: 'sensitive' }
  return { key, status: visibility, reason: 'approved' }
}

async function verifyAssets(item: BundleItem, verified: Map<string, boolean>) {
  for (const asset of item.media) {
    const key = canonicalJson([asset.sha256, asset.bytes, asset.contentType])
    const available = verified.get(key) ?? (await validAsset(asset))
    verified.set(key, available)
    if (!available) return false
  }
  return true
}

export async function reviewBundle(
  release: string,
  manifest: Manifest,
  bound: boolean,
  catalog?: Record<string, unknown>,
) {
  const { source, version, sourceSha256, items } = manifest
  const targetUserId = bound ? manifest.targetUserId : null
  const counts = { discovered: items.length, shared: 0, personal: 0, held: 0, excluded: 0, failed: 0 }
  const rows: (ReviewRow & { sources: string[] })[] = []
  const entries: BundleItem[] = []
  const verified = new Map<string, boolean>()
  for (const item of items) {
    let row = checkItem(item, targetUserId)
    if (row.status === 'shared' || row.status === 'personal') {
      if (await verifyAssets(item, verified)) entries.push(item)
      else row = { key: item.key, status: 'failed', reason: 'media_unavailable' }
    }
    rows.push({ ...row, sources: item.sources })
    counts[row.status]++
  }
  const digest = sha256Hex(canonicalJson([release, source, version, targetUserId, rows]))
  const report = {
    release,
    source,
    sourceSha256,
    version,
    digest,
    targetUserId,
    counts,
    rows,
    ...(catalog === undefined ? {} : { catalog }),
  }
  const workbench = source === 'tutorial' ? ('ic' as const) : source === 'cy-cc0' ? ('cy' as const) : source
  return { report, entries, workbench }
}
export type ReviewedBundle = Awaited<ReturnType<typeof reviewBundle>>
