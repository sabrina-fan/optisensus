import type { AccessStore } from '../access-store.ts'
import { forOpening } from '../access-records.ts'
import { canWriteRole } from '../access-policy.ts'
import type { ImportsStore } from '../imports-store.ts'
import { validAsset } from '../imports/bundle-files.ts'
import type { Adapter, AdapterContext, AdapterResult } from './adapter-types.ts'
import {
  fileOutcomes,
  manifestFile,
  preservedResult,
  referenceDigest,
  rejectedResult,
  target,
} from './adapter-util.ts'
import { ownerNamespaceFor, type MigrationTarget } from './types.ts'
import {
  inspectProject,
  labelOf,
  matchesDocuments,
  missingMedia,
  type Archive,
  type Entry,
} from './ic-project-archive.ts'
import { savePopost, type ProjectStore } from './ic-project-popost.ts'
import { sha256 } from './util.ts'

export type IcProjectStores = {
  projectId: string
  access: Pick<AccessStore, 'projectFor' | 'membershipFor' | 'entitlementFor'>
  bundles: Pick<ImportsStore['bundles'], 'list' | 'item' | 'copy'>
  popost: ProjectStore
}
type Scope = Parameters<IcProjectStores['bundles']['list']>[0]
async function authorized({ access, projectId }: IcProjectStores, scope: Scope) {
  const { workspaceId, userId, ownerNamespace } = scope
  const grant = await access.entitlementFor(workspaceId, 'ic')
  if (grant?.ownerNamespace !== ownerNamespace) return false
  const member = forOpening(await access.membershipFor(workspaceId, userId), grant)
  if (!member || !canWriteRole(member.role)) return false
  return (await access.projectFor(workspaceId, 'ic', ownerNamespace, projectId))?.id === projectId
}
function mapped(
  context: AdapterContext,
  targets: MigrationTarget[],
  reasonCodes: string[],
  archive?: Archive,
  missingReferenceDigests: string[] = [],
): AdapterResult {
  const { unit } = context
  const sourceKey = manifestFile(unit).sourceKey
  return {
    status: 'mapped',
    targets,
    reasonCodes,
    originalPreserved: true,
    metrics: archive?.metrics ?? { media_files: 1 },
    missingReferenceDigests,
    unmappedFields: archive?.unmappedFields ?? [],
    fileOutcomes: fileOutcomes(unit, 'mapped', reasonCodes),
    mappings: targets.map(({ kind, id, status }) => ({
      sourceKey,
      targetKind: kind,
      targetId: id,
      status,
      reasonCodes,
    })),
  }
}
async function standalone(context: AdapterContext, entries: Entry[]) {
  const file = manifestFile(context.unit)
  const targets: MigrationTarget[] = []
  for (const entry of entries)
    for (const asset of entry.media) {
      if (labelOf(entry, asset.key) !== file.name || asset.sha256 !== file.digest) continue
      if (asset.visibility === 'shared' && (await validAsset(asset)))
        targets.push(target('ic_bundle_media', entry.id + ':' + asset.key, 'reused', 'not_applicable'))
    }
  return targets.length
    ? mapped(context, targets, ['REVIEWED_MEDIA_REUSED', 'ORIGINAL_PRESERVED'])
    : preservedResult({ unit: context.unit, reasonCodes: ['MEDIA_UNMATCHED', 'ORIGINAL_PRESERVED'] })
}
async function saveCopy(
  stores: IcProjectStores,
  scope: Scope,
  entry: Entry,
  requestKey: string,
  previous: Set<string>,
) {
  const copy = await stores.bundles.copy(scope, entry.id, requestKey)
  const read = await stores.bundles.item(scope, copy.id)
  if (read.visibility !== 'copy' || read.key !== entry.key || read.revision < 1)
    throw new Error('IC_COPY_READBACK')
  return target('ic_bundle_copy', copy.id, previous.has(copy.id) ? 'reused' : 'created', 'retained')
}
function preserve(context: AdapterContext, archive: Archive, reason: string, missing = archive.missing) {
  return preservedResult({
    unit: context.unit,
    metrics: archive.metrics,
    unmappedFields: archive.unmappedFields,
    missingReferenceDigests: missing,
    reasonCodes: [reason, 'ORIGINAL_PRESERVED'],
  })
}
async function migrate(
  context: AdapterContext,
  stores: IcProjectStores,
  scope: Scope,
  entries: Entry[],
  previous: Set<string>,
) {
  const file = manifestFile(context.unit)
  const archive = await inspectProject(file)
  if (!archive.valid || archive.missing.length) return preserve(context, archive, 'PROJECT_INCOMPLETE')
  const matches = entries.filter((e) => e.kind === archive.kind && matchesDocuments(e, archive))
  const entry = matches[0]
  if (!entry || matches.length !== 1)
    return preserve(context, archive, 'REVIEWED_ENTRY_NOT_UNIQUE', [referenceDigest(file.digest)])
  const missing = await missingMedia(entry, archive, file, context.sourceFiles)
  if (missing.length) return preserve(context, archive, 'MEDIA_INCOMPLETE', missing)
  const requestKey = 'mig_' + sha256(file.digest)
  const reasons = ['ORIGINAL_PRESERVED', 'REVIEWED_MEDIA_REUSED', 'NO_RENDER']
  const lineage = target('ic_bundle_entry', entry.id, 'reused', 'not_applicable')
  if (archive.kind === 'ic-remake') {
    if (!entry.media.some((m) => m.sha256 === archive.map.hash)) {
      missing.push(referenceDigest(String(archive.map.hash)))
      reasons.push('REFERENCE_HASH_MISMATCH')
    }
    const copy = await saveCopy(stores, scope, entry, requestKey, previous)
    return mapped(context, [copy, lineage], [...reasons, 'REVIEW_NOT_REINTERPRETED'], archive, missing)
  }
  const { userId, ...base } = scope
  const project = await savePopost(
    stores.popost,
    { ...base, workbench: 'ic', ownerUserId: userId, projectId: stores.projectId },
    {
      canvas: archive.canvas,
      requestKey,
      now: context.now,
      name: entry.title,
      graphic: archive.kind === 'ic-pages',
    },
  )
  return project
    ? mapped(context, [project, lineage], reasons, archive)
    : preserve(context, archive, 'SPEC_UNSUPPORTED')
}

export function createIcProjectAdapters(stores: IcProjectStores) {
  const run: Adapter = async (context) => {
    const { workspaceId, userId } = context.scope
    const scope = {
      workspaceId,
      userId,
      ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
      workbench: 'ic' as const,
    }
    if (!(await authorized(stores, scope)))
      return rejectedResult({ unit: context.unit, reasonCodes: ['IC_WRITE_DENIED'] })
    const rows = await stores.bundles.list(scope)
    const kinds = context.unit.kind.startsWith('remake-') ? ['ic-remake'] : ['ic-pages', 'ic-popost']
    const shared = rows.filter(
      (r) => r.source === 'ic' && r.visibility === 'shared' && kinds.includes(r.kind),
    )
    const entries = await Promise.all(shared.map((r) => stores.bundles.item(scope, r.id)))
    if (context.unit.kind.endsWith('-media')) return standalone(context, entries)
    return migrate(context, stores, scope, entries, new Set(rows.map((r) => r.id)))
  }
  return { 'popost-zip': run, 'popost-media': run, 'remake-zip': run, 'remake-media': run }
}
