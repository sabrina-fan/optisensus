import { readPersonalGrant } from './personal-assets-client.ts'
import type { PersonalAssetEntryView } from './personal-assets-model.ts'

type PersonalAssetPreview =
  | { ok: true; url: string; expiresAt: string; versionId: string }
  | { ok: false; message: string }

export type PersonalAssetPreviewMap = Record<string, PersonalAssetPreview>

async function loadPreview(base: string, entry: PersonalAssetEntryView): Promise<PersonalAssetPreview> {
  const result = await readPersonalGrant(base, entry.id, 'preview')
  if (!result.ok) return { ok: false, message: result.message }
  const grant = result.data
  if (grant.entryId !== entry.id || grant.versionId !== entry.assetVersionId || grant.purpose !== 'preview') {
    return { ok: false, message: '预览授权与素材版本不匹配' }
  }
  return { ok: true, url: grant.url, expiresAt: grant.expiresAt, versionId: grant.versionId }
}

export async function loadEntryPreviews(
  base: string,
  entries: readonly PersonalAssetEntryView[],
): Promise<PersonalAssetPreviewMap> {
  const media = entries.filter(
    (entry) => entry.kind !== 'text' && entry.kind !== 'model' && entry.file !== null,
  )
  const pairs = await Promise.all(
    media.map(async (entry) => [entry.id, await loadPreview(base, entry)] as const),
  )
  return Object.fromEntries(pairs)
}
