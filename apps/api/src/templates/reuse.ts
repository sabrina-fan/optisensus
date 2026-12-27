import { parseStyle, parseStyleTemplateSnapshotValue, recordOf } from '../gallery/policy-common.ts'
import type { BundleItem } from '../imports/bundle-policy.ts'
import { readBundle } from '../imports/bundle-files.ts'
import type { ImportsStore } from '../imports-store.ts'
import { TemplateError } from './errors.ts'
import { parseTemplateSnapshot } from './snapshot.ts'
import type { JsonValue } from './types.ts'

type Bundles = ImportsStore['bundles']

function denied(): never {
  throw new TemplateError('TEMPLATE_UNAUTHORIZED', 'bundle source required')
}

function originalHash(item: BundleItem) {
  const { library, kind, family, note } = item.payload
  const style = parseStyle({ entryId: null, name: item.title, library, kind, family, note })
  if (style && style.kind !== 'engine') return parseTemplateSnapshot(style).snapshotHash
  return undefined
}

export function sameStyle(previous: JsonValue, next: JsonValue) {
  const before = parseStyleTemplateSnapshotValue(previous)
  const after = parseStyleTemplateSnapshotValue(next)
  return (
    before &&
    after &&
    parseTemplateSnapshot(before.style).snapshotHash === parseTemplateSnapshot(after.style).snapshotHash
  )
}

// 只接受已发布批次的内容摘要。撤回后仍保留原件指纹用于拒绝重提。
function sharedEntries(report: Record<string, unknown> | undefined) {
  if (!Array.isArray(report?.rows)) denied()
  return new Set(
    report.rows
      .map(recordOf)
      .filter((row) => row?.status === 'shared')
      .map((row) => row?.key),
  )
}
async function releasedStyles(bundles: Bundles, release: string) {
  const report = await bundles.report(release)
  const shared = sharedEntries(report)
  const hashes = new Set<string>()
  if (!shared.size) return hashes
  const manifest = await readBundle(release).catch(denied)
  if (manifest.source !== 'cy' || manifest.version !== report.version) denied()
  for (const item of manifest.items) {
    if (item.kind !== 'cy-style' || item.visibility !== 'shared' || !shared.has(item.key)) continue
    const hash = originalHash(item)
    if (hash) hashes.add(hash)
  }
  return hashes
}

function publishedAfter(createdAt: unknown, writtenAt?: Date) {
  return writtenAt && createdAt instanceof Date && writtenAt < createdAt
}

export function templatePolicy(store: () => Promise<ImportsStore>) {
  // 仅缓存不可变内容，发布列表与当前使用权始终重新查库。
  const fingerprints = new Map<string, Set<string>>()
  return {
    async requireActive(id: string) {
      if (!(await (await store()).bundles.activeCyStyle(id))) denied()
    },
    async requireIndependent(value: JsonValue, writtenAt?: Date) {
      const snapshot = parseStyleTemplateSnapshotValue(value)
      if (!snapshot || snapshot.style.kind === 'engine') return
      const hash = parseTemplateSnapshot({ ...snapshot.style, entryId: null }).snapshotHash
      const { bundles } = await store()
      for (const { source, release, createdAt } of await bundles.batches()) {
        if (source !== 'cy' || typeof release !== 'string') continue
        if (publishedAfter(createdAt, writtenAt)) continue
        const styles = fingerprints.get(release) ?? (await releasedStyles(bundles, release))
        fingerprints.set(release, styles)
        if (styles.has(hash)) denied()
      }
    },
  }
}
