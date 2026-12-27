import { parseStyle, parseStyleTemplateSnapshotValue } from '../gallery/policy-common.ts'
import type { ImportsStore } from '../imports-store.ts'
import { TemplateError } from './errors.ts'
import { parseTemplateSnapshot } from './snapshot.ts'
import type { JsonValue } from './types.ts'

type Bundles = ImportsStore['bundles']

function denied(): never {
  throw new TemplateError('TEMPLATE_UNAUTHORIZED', 'bundle source required')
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

async function releasedStyles(bundles: Bundles, batchId: string) {
  const hashes = new Set<string>()
  for (const item of await bundles.cyStyleOriginals(batchId)) {
    const style = parseStyle({ entryId: null, ...item })
    if (style && style.kind !== 'engine') hashes.add(parseTemplateSnapshot(style).snapshotHash)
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
      for (const { id, createdAt } of await bundles.cyStyleBatches()) {
        if (typeof id !== 'string') denied()
        if (publishedAfter(createdAt, writtenAt)) continue
        const styles = fingerprints.get(id) ?? (await releasedStyles(bundles, id))
        fingerprints.set(id, styles)
        if (styles.has(hash)) denied()
      }
    },
  }
}
