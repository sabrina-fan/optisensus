import { runAdapter, useCompiledApi } from '../adapter.mts'
import { createHash } from 'node:crypto'
import type { PersonalAssetRecord } from '../../../apps/api/src/personal-assets/types.ts'

useCompiledApi()
const { buildAssetPackage, parseAssetPackage } =
  await import('../../../apps/api/src/personal-assets/package.ts')
const { PersonalAssetError } = await import('../../../apps/api/src/personal-assets/errors.ts')

type Entry = { id: string; title: string; version: string }
type Input = { entries: Entry[]; files: Record<string, string>; declaredSha256?: string }
const date = new Date(0)
const times = { createdAt: date.toISOString(), updatedAt: date.toISOString() }
function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}
function record({ id, title, version }: Entry, files: Map<string, Buffer>): PersonalAssetRecord {
  const data = files.get(version)
  return {
    ...times,
    id,
    title,
    kind: 'video',
    assetVersionId: version,
    tags: [],
    category: null,
    source: null,
    metadata: null,
    content: null,
    status: 'active',
    deletedAt: null,
    references: [],
    file: {
      ...times,
      assetVersionId: version,
      fileName: 'clip.mp4',
      contentType: 'video/mp4',
      byteSize: data?.length ?? 3,
      sha256: data ? digest(data) : '0'.repeat(64),
      width: null,
      height: null,
      durationMs: null,
      platformUploadId: null,
    },
  }
}
await runAdapter((input: Input) => {
  const files = new Map(Object.entries(input.files).map(([key, value]) => [key, Buffer.from(value)] as const))
  try {
    const { zip } = buildAssetPackage(
      input.entries.map((entry) => record(entry, files)),
      files,
      date,
    )
    const parsed = parseAssetPackage(zip, input.declaredSha256)
    return {
      files: parsed.files.length,
      entries: parsed.entries.map((entry) => {
        const bytes = entry.storageKey && parsed.fileBytes.get(entry.storageKey)
        if (!bytes) throw new Error('重读后缺少视频引用')
        return [entry.title, digest(bytes)]
      }),
    }
  } catch (error) {
    if (error instanceof PersonalAssetError && error.code === 'PERSONAL_ASSET_PACKAGE_INVALID')
      return { error: error.code }
    throw error
  }
})
