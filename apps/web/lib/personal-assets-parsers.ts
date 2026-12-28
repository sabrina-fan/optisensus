import type {
  PersonalAssetEntryView,
  PersonalAssetExportPackage,
  PersonalAssetFileView,
  PersonalAssetKind,
  PersonalAssetListResult,
  PersonalAssetMutationResult,
  PersonalAssetReadGrant,
  PersonalAssetReceiptView,
  PersonalAssetReferenceView,
} from './personal-assets-model.ts'

type Rec = Record<string, unknown>

const KINDS: readonly PersonalAssetKind[] = ['text', 'image', 'video', 'audio', 'model']

function recordOf(value: unknown): Rec | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Rec) : undefined
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function nullableString(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function nullableNumber(value: unknown): number | null | undefined {
  if (value === null) return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return undefined
}

function isKind(value: unknown): value is PersonalAssetKind {
  return typeof value === 'string' && (KINDS as readonly string[]).includes(value)
}

function isUnsignedInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

function allStringsPresent(values: ReadonlyArray<string | undefined>): boolean {
  return values.every((value) => typeof value === 'string' && value.length > 0)
}

function parseFileFields(raw: Rec): PersonalAssetFileView | undefined {
  const assetVersionId = stringOf(raw.assetVersionId)
  const fileName = stringOf(raw.fileName)
  const contentType = stringOf(raw.contentType)
  const sha256 = stringOf(raw.sha256)
  const byteSize = nullableNumber(raw.byteSize)
  const width = nullableNumber(raw.width)
  const height = nullableNumber(raw.height)
  const durationMs = nullableNumber(raw.durationMs)
  const strings = [assetVersionId, fileName, contentType, sha256]
  const numbersValid = byteSize !== null && byteSize !== undefined && width !== undefined
  if (!allStringsPresent(strings) || !numbersValid || height === undefined || durationMs === undefined) {
    return undefined
  }
  return {
    assetVersionId: assetVersionId!,
    fileName: fileName!,
    contentType: contentType!,
    byteSize: byteSize!,
    sha256: sha256!,
    width,
    height,
    durationMs,
  }
}

function parseFile(value: unknown): PersonalAssetFileView | null | undefined {
  if (value === null) return null
  const raw = recordOf(value)
  if (!raw) return undefined
  return parseFileFields(raw)
}

function parseReference(value: unknown): PersonalAssetReferenceView | undefined {
  const raw = recordOf(value)
  if (!raw) return undefined
  const id = stringOf(raw.id)
  const entryId = stringOf(raw.entryId)
  const target = stringOf(raw.target)
  const state = stringOf(raw.state)
  const assetVersionId = nullableString(raw.assetVersionId)
  const createdAt = stringOf(raw.createdAt)
  const updatedAt = stringOf(raw.updatedAt)
  const required = [id, entryId, target, state, createdAt, updatedAt]
  if (!allStringsPresent(required) || assetVersionId === undefined) return undefined
  return {
    id: id!,
    entryId: entryId!,
    target: target!,
    state: state!,
    assetVersionId,
    createdAt: createdAt!,
    updatedAt: updatedAt!,
  }
}

type EntryBasics = Pick<
  PersonalAssetEntryView,
  'id' | 'kind' | 'title' | 'content' | 'assetVersionId' | 'file'
>

function parseEntryBasics(raw: Rec): EntryBasics | undefined {
  const id = stringOf(raw.id)
  const kind = raw.kind
  const title = stringOf(raw.title)
  const content = nullableString(raw.content)
  const assetVersionId = nullableString(raw.assetVersionId)
  const file = parseFile(raw.file)
  if (!id || !isKind(kind) || !title) return undefined
  if (content === undefined || assetVersionId === undefined || file === undefined) return undefined
  return { id, kind, title, content, assetVersionId, file }
}

type EntryDetails = Pick<PersonalAssetEntryView, 'category' | 'source' | 'createdAt' | 'updatedAt'>

function parseEntryDetails(raw: Rec): EntryDetails | undefined {
  const category = nullableString(raw.category)
  const source = nullableString(raw.source)
  const createdAt = stringOf(raw.createdAt)
  const updatedAt = stringOf(raw.updatedAt)
  if (category === undefined || source === undefined) return undefined
  if (!createdAt || !updatedAt) return undefined
  return { category, source, createdAt, updatedAt }
}

function parseEntryTags(raw: Rec): string[] | undefined {
  if (!Array.isArray(raw.tags)) return undefined
  if (!raw.tags.every((tag) => typeof tag === 'string')) return undefined
  return raw.tags as string[]
}

function parseEntryMetadata(raw: Rec): Record<string, unknown> | null | undefined {
  if (raw.metadata === null || raw.metadata === undefined) return null
  return recordOf(raw.metadata)
}

function parseEntryReferences(raw: Rec): PersonalAssetReferenceView[] | undefined {
  if (!Array.isArray(raw.references)) return undefined
  const references = raw.references.map(parseReference)
  if (references.some((reference) => reference === undefined)) return undefined
  return references as PersonalAssetReferenceView[]
}

function parseEntry(value: unknown): PersonalAssetEntryView | undefined {
  const raw = recordOf(value)
  if (!raw) return undefined
  const basics = parseEntryBasics(raw)
  const details = parseEntryDetails(raw)
  const tags = parseEntryTags(raw)
  const metadata = parseEntryMetadata(raw)
  const references = parseEntryReferences(raw)
  if (!basics || !details || !tags || metadata === undefined || !references) return undefined
  return { ...basics, ...details, tags, metadata, references }
}

function parseReceipt(value: unknown): PersonalAssetReceiptView | undefined {
  const raw = recordOf(value)
  if (!raw) return undefined
  const receiptId = nullableString(raw.receiptId)
  const digest = raw.digest
  const savedAt = nullableString(raw.savedAt)
  const revision = raw.revision
  const entryCount = raw.entryCount
  if (receiptId === undefined || savedAt === undefined || !isDigest(digest)) return undefined
  if (!isUnsignedInteger(revision) || !isUnsignedInteger(entryCount)) return undefined
  return { receiptId, revision, digest, entryCount, savedAt }
}

export function parseListResult(value: unknown): PersonalAssetListResult | undefined {
  const raw = recordOf(value)
  if (!raw || raw.status !== 'ok' || !Array.isArray(raw.entries)) return undefined
  const entries = raw.entries.map(parseEntry)
  const receipt = parseReceipt(raw.receipt)
  if (entries.some((entry) => entry === undefined) || !receipt) return undefined
  return {
    entries: entries as PersonalAssetEntryView[],
    receipt,
    count: typeof raw.count === 'number' ? raw.count : entries.length,
    total: typeof raw.total === 'number' ? raw.total : entries.length,
  }
}

type EntrySlice = {
  entry: PersonalAssetEntryView | null
  entries: PersonalAssetEntryView[]
}

function parseMutationEntries(raw: Rec): EntrySlice | undefined {
  const entry = raw.entry === undefined ? null : parseEntry(raw.entry)
  if (entry === undefined) return undefined
  if (raw.entries === undefined) return { entry, entries: [] }
  if (!Array.isArray(raw.entries)) return undefined
  const entries = raw.entries.map(parseEntry)
  if (entries.some((item) => item === undefined)) return undefined
  return { entry, entries: entries as PersonalAssetEntryView[] }
}

function parseOutbox(value: unknown): { ok: boolean; outbox?: { drained: number; pending: number } } {
  if (value === undefined || value === null) return { ok: true }
  const raw = recordOf(value)
  if (!raw || typeof raw.drained !== 'number' || typeof raw.pending !== 'number') return { ok: false }
  return { ok: true, outbox: { drained: raw.drained, pending: raw.pending } }
}

function parseOptionalIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) return undefined
  return value.filter((id): id is string => typeof id === 'string')
}

function parseOptionalLists(raw: Rec): { edited?: string[]; removed?: string[] } | undefined {
  const edited = parseOptionalIds(raw.edited)
  const removed = parseOptionalIds(raw.removed)
  if (raw.edited !== undefined && !edited) return undefined
  if (raw.removed !== undefined && !removed) return undefined
  return { ...(edited ? { edited } : {}), ...(removed ? { removed } : {}) }
}

function parseMissing(value: unknown): Record<string, boolean> | undefined {
  if (value === undefined) return undefined
  return recordOf(value) as Record<string, boolean> | undefined
}

function importedCount(raw: Rec): number | undefined {
  const imported = recordOf(raw.imported)
  return typeof imported?.count === 'number' ? imported.count : undefined
}

function composeMutation(input: {
  slice: EntrySlice
  receipt: PersonalAssetReceiptView
  outbox: { drained: number; pending: number } | undefined
  lists: { edited?: string[]; removed?: string[] }
  missing: Record<string, boolean> | undefined
  imported: number | undefined
}): PersonalAssetMutationResult {
  const { slice, receipt, outbox, lists, missing, imported } = input
  return {
    ...slice,
    receipt,
    ...(imported === undefined ? {} : { importedCount: imported }),
    ...(outbox === undefined ? {} : { outbox }),
    ...lists,
    ...(missing === undefined ? {} : { missing }),
  }
}

export function parseMutationResult(value: unknown): PersonalAssetMutationResult | undefined {
  const raw = recordOf(value)
  if (!raw || raw.status !== 'ok') return undefined
  const receipt = parseReceipt(raw.receipt)
  const slice = parseMutationEntries(raw)
  const outbox = parseOutbox(raw.outbox)
  const lists = parseOptionalLists(raw)
  const missing = parseMissing(raw.missing)
  if (!receipt || !slice || !outbox.ok || !lists) return undefined
  if (raw.missing !== undefined && !missing) return undefined
  return composeMutation({
    slice,
    receipt,
    outbox: outbox.outbox,
    lists,
    missing,
    imported: importedCount(raw),
  })
}

export function parseReferenceResult(
  value: unknown,
): { reference: PersonalAssetReferenceView; receipt: PersonalAssetReceiptView } | undefined {
  const raw = recordOf(value)
  if (!raw || raw.status !== 'ok') return undefined
  const reference = parseReference(raw.reference)
  const receipt = parseReceipt(raw.receipt)
  if (!reference || !receipt) return undefined
  return { reference, receipt }
}

export function parseGrantResult(value: unknown): PersonalAssetReadGrant | undefined {
  const raw = recordOf(value)
  const grant = recordOf(raw?.grant)
  if (!raw || raw.status !== 'ok' || !grant) return undefined
  const grantId = stringOf(grant.grantId)
  const url = stringOf(grant.url)
  const method = stringOf(grant.method)
  const expiresAt = stringOf(grant.expiresAt)
  const purpose = stringOf(grant.purpose)
  const versionId = stringOf(grant.versionId)
  const entryId = stringOf(grant.entryId)
  const fields = [grantId, url, expiresAt, purpose, versionId, entryId]
  if (method !== 'GET' || !allStringsPresent(fields)) return undefined
  return {
    grantId: grantId!,
    url: url!,
    method,
    expiresAt: expiresAt!,
    purpose: purpose!,
    versionId: versionId!,
    entryId: entryId!,
  }
}

function parseExportFile(value: unknown): PersonalAssetExportPackage['files'][number] | undefined {
  const file = recordOf(value)
  if (!file) return undefined
  const storageKey = stringOf(file.storageKey)
  const path = stringOf(file.path)
  const mimeType = stringOf(file.mimeType)
  const bytes = file.bytes
  const sha256 = stringOf(file.sha256)
  const required = [storageKey, path, mimeType, sha256]
  if (!allStringsPresent(required) || typeof bytes !== 'number') return undefined
  return { storageKey: storageKey!, path: path!, mimeType: mimeType!, bytes, sha256: sha256! }
}

function parseExportFiles(value: unknown): PersonalAssetExportPackage['files'] | undefined {
  if (!Array.isArray(value)) return undefined
  const files = value.map(parseExportFile)
  if (files.some((file) => file === undefined)) return undefined
  return files as PersonalAssetExportPackage['files']
}

function parseExportAssets(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined
  const assets = value.map(recordOf)
  if (assets.some((asset) => asset === undefined)) return undefined
  return assets as Record<string, unknown>[]
}

function parseExportPackage(pkg: Rec): PersonalAssetExportPackage | undefined {
  const fileName = stringOf(pkg.fileName)
  const mimeType = stringOf(pkg.mimeType)
  const byteSize = pkg.byteSize
  const sha256 = stringOf(pkg.sha256)
  const contentBase64 = stringOf(pkg.contentBase64)
  const required = [fileName, mimeType, sha256, contentBase64]
  if (!allStringsPresent(required) || typeof byteSize !== 'number') return undefined
  const files = parseExportFiles(pkg.files)
  const assets = parseExportAssets(pkg.assets)
  if (!files || !assets) return undefined
  return {
    fileName: fileName!,
    mimeType: mimeType!,
    byteSize,
    sha256: sha256!,
    contentBase64: contentBase64!,
    assets,
    files,
  }
}

export function parseExportResult(
  value: unknown,
): { package: PersonalAssetExportPackage; receipt: PersonalAssetReceiptView } | undefined {
  const raw = recordOf(value)
  const receipt = parseReceipt(raw?.receipt)
  const pkgRaw = recordOf(raw?.package)
  if (!raw || raw.status !== 'ok' || !receipt || !pkgRaw) return undefined
  const parsed = parseExportPackage(pkgRaw)
  if (!parsed) return undefined
  return { package: parsed, receipt }
}
