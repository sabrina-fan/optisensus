import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.js'
import { buildAssetPackage, type BuiltAssetPackage } from './package.js'
import { PersonalAssetError } from './errors.js'
import { requireId, type ExportPackageInput } from './policy.js'
import { fetchPersonalVersionBytes, issuePersonalReadGrant } from './storage.js'
import type { PersonalAssetOperations } from './common.js'
import type { PersonalAssetReceipt, PersonalAssetRecord } from './types.js'

export type ReadGrantView = {
  grantId: string
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
  entryId: string
}

export async function issueEntryReadGrant(
  ops: PersonalAssetOperations,
  entryId: string,
  purpose: 'preview' | 'transfer',
): Promise<ReadGrantView> {
  const { platform, caller, store, scope } = ops
  const id = requireId(entryId)
  const entry = await store.entry(scope, id)
  if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
  const versionId = entry.file?.assetVersionId
  if (!versionId) throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
  const grant = await issuePersonalReadGrant(platform, caller, versionId, purpose)
  return {
    grantId: grant.grantId,
    url: grant.url,
    method: grant.method,
    expiresAt: grant.expiresAt,
    purpose,
    versionId,
    entryId: entry.id,
  }
}

function selectEntries(
  entries: readonly PersonalAssetRecord[],
  input: ExportPackageInput,
): PersonalAssetRecord[] {
  if (input.entryIds === undefined) {
    if (entries.length === 0) throw new PersonalAssetError('PERSONAL_ASSET_EXPORT_EMPTY')
    return [...entries]
  }
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const selected: PersonalAssetRecord[] = []
  for (const entryId of input.entryIds) {
    const entry = byId.get(entryId)
    if (!entry) throw new PersonalAssetError('PERSONAL_ASSET_NOT_FOUND')
    selected.push(entry)
  }
  if (selected.length === 0) throw new PersonalAssetError('PERSONAL_ASSET_EXPORT_EMPTY')
  return selected
}

async function fetchEntryFiles(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  entries: readonly PersonalAssetRecord[],
): Promise<Map<string, Buffer>> {
  const fetched = new Map<string, Buffer>()
  for (const entry of entries) {
    const file = entry.file
    if (!file || fetched.has(file.assetVersionId)) continue
    const bytes = await fetchPersonalVersionBytes(platform, caller, file)
    fetched.set(file.assetVersionId, bytes)
  }
  return fetched
}

export type ExportOutcome = {
  package: BuiltAssetPackage
  receipt: PersonalAssetReceipt
}

export async function exportPersonalPackage(
  ops: PersonalAssetOperations,
  input: ExportPackageInput,
  now: Date,
): Promise<ExportOutcome> {
  const { platform, caller, store, scope } = ops
  const snapshot = await store.snapshot(scope)
  const selected = selectEntries(snapshot.entries, input)
  const fetched = await fetchEntryFiles(platform, caller, selected)
  const built = buildAssetPackage(selected, fetched, now)
  return { package: built, receipt: snapshot.receipt }
}
