// CY-009 upgrade preflight. Never infer ownership, authorize use or mutate templates.
import { publishedTemplate } from '../../apps/api/src/gallery/bundle.ts'
import { parseStyleTemplateSnapshotValue } from '../../apps/api/src/gallery/policy-common.ts'
import { parseTemplateSnapshot } from '../../apps/api/src/templates/snapshot.ts'
import { bundleId, fingerprint, readInventory, requireValid } from './cy-template-legacy-input.mts'

type Inventory = ReturnType<typeof readInventory>
type Entry = Inventory['entries'][number]
type Version = Inventory['templates'][number]['versions'][number]
type Finding = {
  templateRef: string
  ref: string
  classification: string
  batchStatus?: string
  sourceRef?: string
}

function oldSnapshot(v: Version) {
  const snapshot = parseStyleTemplateSnapshotValue(v.snapshot)
  if (!snapshot || parseTemplateSnapshot(snapshot).snapshotHash !== v.hash) return
  const { style, authorization: a } = snapshot
  if (style.entryId !== null || style.kind === 'engine' || a.status !== 'authorized' || a.expiresAt !== null)
    return
  return snapshot
}

function oldShape(v: Version) {
  const snapshot = oldSnapshot(v)
  if (!snapshot) return
  const { cover, preview, authorization: a } = snapshot
  if (!a.licenseId || !bundleId.test(a.licenseId) || a.scope !== 'CY 随包风格 · ' + cover.label) return
  if (preview && preview.label !== cover.label) return
  if (!/^[\w-][\w.-]* · v[1-9]\d*$/u.test(cover.label)) return
  return { label: cover.label, licenseId: a.licenseId }
}

// Compare the complete canonical content reconstructed from an immutable entry.
// The random name of the saved template is deliberately outside this comparison.
function matches(v: Version, e: Entry) {
  if (e.payload.kind === 'engine') return false
  const item = {
    id: e.id,
    source: 'cy',
    visibility: 'shared',
    kind: 'cy-style',
    key: e.key,
    version: e.batch.version,
    title: e.title,
    payload: e.payload,
  }
  const parsed = publishedTemplate({ item }, e.id)
  return (
    parsed.ok &&
    parsed.value.source.kind === 'snapshot' &&
    parseTemplateSnapshot(parsed.value.source.snapshot).snapshotHash === v.hash
  )
}
function historyOf(entries: Entry[]) {
  const byId = new Map<string, Entry>()
  const byLabel = new Map<string, Entry[]>()
  for (const e of entries) {
    byId.set(e.id, e)
    const label = e.key + ' · v' + String(e.batch.version)
    const rows = byLabel.get(label) ?? []
    rows.push(e)
    byLabel.set(label, rows)
  }
  return { byId, byLabel }
}

function review(v: Version, history: ReturnType<typeof historyOf>) {
  const hint = oldShape(v)
  if (!hint) return
  const rows = history.byLabel.get(hint.label) ?? []
  if (rows.length > 1) return { classification: 'ambiguous_history' }
  const entry = rows[0]
  if (!entry) return { classification: 'missing_history' }
  if (entry.id !== hint.licenseId || !matches(v, entry)) return { classification: 'evidence_mismatch' }
  const { batch } = entry
  const classification = v.at < batch.start || v.at > batch.end ? 'outside_window' : 'legacy_candidate'
  return { classification, batchStatus: batch.status, sourceRef: fingerprint(batch.id, entry.id) }
}
function inspect(data: Inventory) {
  const history = historyOf(data.entries)
  const findings: Finding[] = []
  let bound = 0,
    versions = 0
  for (const template of data.templates) {
    let unresolved = false
    for (const v of template.versions) {
      versions++
      const identity = { templateRef: template.ref, ref: fingerprint(template.ref, v.id, v.hash) }
      if (v.bound !== undefined) {
        if (history.byId.has(v.bound)) bound++
        else findings.push({ ...identity, classification: 'missing_binding_target' })
        continue
      }
      const issue = review(v, history)
      if (issue) {
        unresolved = true
        findings.push({ ...identity, ...issue })
      } else if (unresolved) findings.push({ ...identity, classification: 'review_lineage' })
    }
  }
  const counts = {
    templates: data.templates.length,
    versions,
    batches: data.batches.size,
    entries: data.entries.length,
    bound,
    protectedCopies: data.protectedCopies,
    review: findings.length,
  }
  return findings.length
    ? ({ status: 'blocked', reason: 'manual_review_required', counts, findings } as const)
    : ({ status: 'pass', counts, findings } as const)
}
function invalid() {
  return {
    status: 'invalid' as const,
    reason: 'invalid_or_incomplete_inventory',
    counts: { bound: 0, protectedCopies: 0 },
    findings: [],
  }
}
// Trusted export only. Scope and totals must be checked by the caller before release.
export function inventoryCyTemplates(value: unknown) {
  try {
    return inspect(readInventory(value))
  } catch {
    return invalid()
  }
}
async function fromStdin() {
  try {
    requireValid(process.argv.length === 2)
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of process.stdin) {
      requireValid(Buffer.isBuffer(chunk))
      size += chunk.length
      requireValid(size <= 64 * 1024 * 1024)
      chunks.push(chunk)
    }
    const json = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
    return inventoryCyTemplates(JSON.parse(json))
  } catch {
    return invalid()
  }
}
if (import.meta.main) {
  const report = await fromStdin()
  process.exitCode = report.status === 'pass' ? 0 : report.status === 'blocked' ? 1 : 2
  process.stdout.write(JSON.stringify(report) + '\n')
}
