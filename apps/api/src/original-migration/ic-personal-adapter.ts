import { DatabaseSync } from 'node:sqlite'
import { selectIcOwner, type IcSourcePolicy } from './ic-source-identity.ts'
import type { Adapter, AdapterContext, AdapterResult, AdapterMapping } from './adapter-types.ts'
import { fileOutcomes, manifestFile, preservedResult, rejectedResult, target } from './adapter-util.ts'
import { personalSqlite, personalZip, type PersonalSource } from './ic-personal-source.ts'
import { personalScope, persistPersonal, type PersonalStore } from './ic-personal-store.ts'
import { deterministicId, digestJson, sha256 } from './util.ts'

const kind = 'personal_asset'
function summary(source: PersonalSource) {
  return {
    personal_items: source.items.length,
    personal_split: Number(source.split),
    personal_unmatched_files: source.unmatched,
    personal_created: 0,
    personal_reused: 0,
    personal_duplicate: 0,
    personal_missing: 0,
    personal_oversize: 0,
    personal_invalid: 0,
    personal_failed: 0,
  }
}

function disposition(failed: number, retained: number, targets: number) {
  if (failed) return 'rejected'
  return retained || !targets ? 'raw_preserved' : 'mapped'
}

function sourceValid(data: Buffer | null, file: ReturnType<typeof manifestFile>): data is Buffer {
  return data !== null && data.length === file.bytes && sha256(data) === file.digest
}

async function migrate(
  context: AdapterContext,
  store: PersonalStore,
  source: PersonalSource,
  bindingKey?: string,
): Promise<AdapterResult> {
  const metrics = summary(source)
  const scope = personalScope(context)
  const reasons: string[] = []
  const missing: string[] = []
  const grouped = new Map<string, AdapterMapping>()
  const { sourceKey } = manifestFile(context.unit)
  const entryId = (identity: string) =>
    deterministicId('cae', digestJson(bindingKey ? [scope, bindingKey, identity] : [scope, identity]), 40)
  for (const [i, item] of source.items.entries()) {
    const ordinal = 'PERSONAL_ITEM_' + (i + 1)
    if ('reason' in item) {
      reasons.push(ordinal + '_' + item.reason)
      if (item.reason === 'MISSING' && item.reference) {
        metrics.personal_missing++
        missing.push(item.reference)
      } else if (item.reason === 'OVERSIZE') metrics.personal_oversize++
      else metrics.personal_invalid++
      continue
    }
    const id = entryId(item.identity)
    const prior = grouped.get(id)
    if (prior) {
      metrics.personal_duplicate++
      grouped.set(id, { ...prior, reasonCodes: [...prior.reasonCodes, ordinal + '_DUPLICATE'] })
      continue
    }
    try {
      const status = await persistPersonal(context, store, id, item.entry)
      if (status === 'created') metrics.personal_created++
      else metrics.personal_reused++
      grouped.set(id, { sourceKey, targetKind: kind, targetId: id, status, reasonCodes: [ordinal] })
    } catch {
      metrics.personal_failed++
      reasons.push(ordinal + '_WRITE_FAILED')
    }
  }
  const mappings = [...grouped.values()]
  if (source.unmatched) reasons.push('PERSONAL_UNMATCHED_FILES')
  const status = disposition(metrics.personal_failed, reasons.length, mappings.length)
  return {
    status,
    metrics,
    mappings,
    targets: mappings.map((m) => target(kind, m.targetId, m.status, 'retained')),
    fileOutcomes: fileOutcomes(context.unit, status, reasons),
    missingReferenceDigests: missing,
    unmappedFields: [],
    reasonCodes: reasons,
    originalPreserved: true,
  }
}

async function fromSqlite(
  context: AdapterContext,
  store: PersonalStore,
  data: Buffer,
  policy?: IcSourcePolicy,
): Promise<AdapterResult> {
  const db = new DatabaseSync(':memory:')
  try {
    db.deserialize(data)
    const owner = await selectIcOwner(db, context, policy, true)
    if ('retained' in owner) return owner.retained
    const { selection } = owner
    let source: PersonalSource
    try {
      source = personalSqlite(selection)
    } catch {
      return preservedResult({
        unit: context.unit,
        metrics: selection.counts,
        reasonCodes: ['PERSONAL_OWNER_UNRESOLVED', ...selection.reasons],
      })
    }
    const result = await migrate(context, store, source, selection.bindingKey)
    const reasonCodes = [...result.reasonCodes, ...selection.reasons]
    const status =
      selection.counts.ic_rows_retained && result.status === 'mapped' ? 'raw_preserved' : result.status
    return {
      ...result,
      status,
      metrics: policy ? { ...result.metrics, ...selection.counts } : result.metrics,
      reasonCodes,
      fileOutcomes: fileOutcomes(context.unit, status, reasonCodes),
    }
  } finally {
    db.close()
  }
}

export function createIcPersonalAdapter(store: PersonalStore, policy?: IcSourcePolicy): Adapter {
  return async (context) => {
    const { unit, artifacts } = context
    const file = manifestFile(unit)
    if (file.credentialBearing || unit.credentialBearing || file.rejectedCode !== null)
      return rejectedResult({ unit, reasonCodes: ['PERSONAL_UNSAFE_SOURCE'] })
    const data = await artifacts.read({
      digest: file.digest,
      bytes: file.bytes,
      credentialBearing: false,
      storageKind: 'raw',
    })
    if (!sourceValid(data, file)) return rejectedResult({ unit, reasonCodes: ['PERSONAL_SOURCE_CHANGED'] })
    if (unit.kind === 'ic-sqlite') return fromSqlite(context, store, data, policy)
    let source: PersonalSource
    try {
      source = personalZip(data)
    } catch {
      return preservedResult({ unit, reasonCodes: ['PERSONAL_UNSUPPORTED_SOURCE'] })
    }
    return migrate(context, store, source)
  }
}
