import type { AccessStore } from '../access-store.ts'
import type { ImportsStore, CreateProjectImportInput, ProjectImportRecord } from '../imports-store.ts'
import type { Adapter, AdapterContext, AdapterResult } from './adapter-types.ts'
import type { ArtifactStore } from './artifact-store.ts'
import type { CatalogUnit } from './catalog-types.ts'
import { rejectedResult, target } from './adapter-util.ts'
import { ownerNamespaceFor, type MigrationScope } from './types.ts'
import {
  catalogOf,
  extractContent,
  inventory,
  logicalId,
  makeReader,
  type Reader,
} from './cy-studio-content.ts'
import { deterministicId, digestJson, isRecord, sha256 } from './util.ts'

const format = 'cy-studio-history'
const kind = 'cy_studio_import'
type Stores = {
  access: Pick<AccessStore, 'projectFor'>
  imports: Pick<
    ImportsStore,
    | 'createPreflight'
    | 'preflightById'
    | 'claimPreflight'
    | 'releasePreflight'
    | 'importBySource'
    | 'importById'
    | 'commitImports'
  >
}
type Destination = { unit: CatalogUnit; sourceProjectId: string; sourceVersion: string }
type Options = Stores & { projectIdFor: (source: Destination) => string | null | Promise<string | null> }

function cyScope(scope: MigrationScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(scope, 'cy'),
    workbench: 'cy' as const,
  }
}

async function authorized(stores: Stores, scope: MigrationScope, projectId: string) {
  const s = cyScope(scope)
  const project = await stores.access.projectFor(s.workspaceId, s.workbench, s.ownerNamespace, projectId)
  return project?.id === projectId
}

function assertSameImport(existing: ProjectImportRecord, input: CreateProjectImportInput, userId: string) {
  if (
    existing.id !== input.id ||
    existing.projectId !== input.projectId ||
    existing.createdByUserId !== userId ||
    existing.sourceDigest !== input.sourceDigest ||
    digestJson(existing.snapshot) !== digestJson(input.snapshot)
  )
    throw new Error('CY import conflict')
}

async function persist(stores: Stores, scope: MigrationScope, input: CreateProjectImportInput) {
  const { imports } = stores
  const s = cyScope(scope)
  const existing = await imports.importBySource(s, input.sourceProjectId, input.sourceVersion)
  if (existing) {
    assertSameImport(existing, input, scope.userId)
    return 'reused'
  }
  const previous = await imports.preflightById(input.preflightId, s)
  if (!previous) {
    await imports.createPreflight({
      ...s,
      id: input.preflightId,
      createdByUserId: scope.userId,
      format,
      formatVersion: 1,
      archiveSha256: input.archiveSha256,
      archiveByteSize: input.archiveByteSize,
      archiveFileName: 'cy-history',
      includeAccountData: false,
      manifestHash: input.sourceDigest,
      report: input.report,
    })
  } else if (previous.createdByUserId !== scope.userId || previous.manifestHash !== input.sourceDigest)
    throw new Error('CY preflight conflict')
  if ((await imports.claimPreflight(input.preflightId, s)) !== 'claimed')
    throw new Error('CY preflight unavailable')
  try {
    await imports.commitImports({ scope: s, preflightId: input.preflightId, records: [input] })
  } catch (error) {
    await imports.releasePreflight(input.preflightId, s)
    throw error
  }
  return 'created'
}

function snapshotOf(record: ProjectImportRecord) {
  const value = record.snapshot
  if (
    record.format !== format ||
    !isRecord(value) ||
    value.schema !== 1 ||
    !isRecord(record.report) ||
    record.report.snapshotDigest !== digestJson(value) ||
    !Array.isArray(value.assets) ||
    !isRecord(value.content)
  )
    return null
  return value
}

// 仅供已授权的迁移调用方回读。HTTP 导入视图仍只展示报告。
async function readSnapshot(stores: Stores, scope: MigrationScope, projectId: string, importId: string) {
  if (!(await authorized(stores, scope, projectId))) return null
  const record = await stores.imports.importById(importId, cyScope(scope))
  if (!record || record.projectId !== projectId || record.createdByUserId !== scope.userId) return null
  return snapshotOf(record)
}

export async function readCyStudioImport(
  stores: Stores,
  scope: MigrationScope,
  projectId: string,
  importId: string,
) {
  const snapshot = await readSnapshot(stores, scope, projectId, importId)
  if (!snapshot) return null
  return {
    kind: snapshot.kind,
    editable: false,
    executable: false,
    content: snapshot.content,
    missing: snapshot.missing,
  }
}

export async function readCyStudioMedia(
  stores: Stores,
  scope: MigrationScope,
  projectId: string,
  importId: string,
  { artifacts, key }: { artifacts: ArtifactStore; key: string },
) {
  const snapshot = await readSnapshot(stores, scope, projectId, importId)
  if (!snapshot || !Array.isArray(snapshot.assets)) return null
  const item: unknown = snapshot.assets.find((asset: unknown) => isRecord(asset) && asset.key === key)
  if (
    !isRecord(item) ||
    typeof item.digest !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(item.digest) ||
    typeof item.bytes !== 'number'
  )
    return null
  const bytes = await artifacts.read({
    digest: item.digest,
    bytes: item.bytes,
    storageKind: 'raw',
    credentialBearing: false,
  })
  return bytes?.length === item.bytes && sha256(bytes) === item.digest ? bytes : null
}

function resultOf(unit: CatalogUnit, r: Reader, id: string, status: 'created' | 'reused'): AdapterResult {
  const reasons = ['CY_HISTORY_ONLY', 'NO_EXECUTION', 'ORIGINAL_PRESERVED', 'RETAIN_ON_ROLLBACK']
  const manifest = unit.manifest
  if (!manifest) throw new Error('CY manifest absent')
  r.mapped.add(manifest.sourceKey)
  return {
    status: 'mapped',
    metrics: {
      files: unit.files.length,
      media: r.assets.size,
      converted: r.mapped.size,
      retained: unit.files.length - r.mapped.size,
    },
    targets: [target(kind, id, status, 'retained')],
    mappings: [
      { sourceKey: manifest.sourceKey, targetKind: kind, targetId: id, status, reasonCodes: reasons },
    ],
    fileOutcomes: unit.files.map(({ sourceKey }) =>
      r.mapped.has(sourceKey)
        ? { sourceKey, disposition: 'mapped', targetId: id, targetKind: kind, reasonCodes: reasons }
        : {
            sourceKey,
            disposition: 'raw_preserved',
            reasonCodes: ['INERT_ATTACHMENT', 'ORIGINAL_PRESERVED'],
          },
    ),
    missingReferenceDigests: [...r.missing].sort(),
    unmappedFields: [...r.unmapped].sort(),
    reasonCodes: reasons,
    originalPreserved: true,
  }
}

function hasContent(r: Reader, timeline: { captions: unknown[]; beats: unknown[]; clips: unknown[] }) {
  return (
    r.assets.size ||
    r.mapped.size ||
    timeline.captions.length ||
    timeline.beats.length ||
    timeline.clips.length
  )
}

function isManifest(data: unknown): data is Record<string, unknown> & { id: string } {
  return isRecord(data) && typeof data.id === 'string' && data.id.trim().length > 0
}

async function prepare(context: AdapterContext) {
  const { unit } = context
  const job = unit.kind === 'cy-job'
  const name = job ? 'job.json' : 'project.json'
  const entries = catalogOf(context)
  if (
    !unit.manifest ||
    entries.get(name)?.sourceKey !== unit.manifest.sourceKey ||
    (!job && unit.kind !== 'cy-studio-project')
  )
    return null
  const reader = makeReader(context, entries)
  const data = await reader.json(name)
  if (!isManifest(data)) return null
  const files = inventory(entries)
  const sourceProjectId = logicalId(unit.kind, data.id)
  const sourceVersion = digestJson(files)
  const content = await extractContent(data, reader, job)
  if (!hasContent(reader, content.timeline)) return null
  const snapshot = {
    schema: 1,
    kind: unit.kind,
    editable: false,
    executable: false,
    content,
    files,
    assets: [...reader.assets.values()],
    missing: [...reader.missing].sort(),
  }
  return { reader, snapshot, sourceProjectId, sourceVersion }
}

// scope 须由调用方校验迁移权限。一个目标项目只容纳一个导入版本。
export function createCyStudioAdapter(options: Options): Adapter {
  return async (context) => {
    const { scope, unit } = context
    const prepared = await prepare(context)
    if (!prepared) return rejectedResult({ unit, reasonCodes: ['CY_MANIFEST_INVALID'] })
    const { reader, snapshot, sourceProjectId, sourceVersion } = prepared
    const projectId = await options.projectIdFor({ unit, sourceProjectId, sourceVersion })
    if (!projectId || !(await authorized(options, scope, projectId)))
      return rejectedResult({ unit, reasonCodes: ['CY_PROJECT_NOT_AUTHORIZED'] })
    const digest = digestJson([cyScope(scope), sourceProjectId, sourceVersion, projectId])
    const id = deterministicId('imp', digest, 32)
    const report = {
      kind: unit.kind,
      editable: false,
      executable: false,
      files: unit.files.length,
      media: reader.assets.size,
      missing: reader.missing.size,
      snapshotDigest: digestJson(snapshot),
    }
    const status = await persist(options, scope, {
      id,
      preflightId: deterministicId('pre', digest, 32),
      archiveSha256: sourceVersion,
      archiveByteSize: unit.files.reduce((n, f) => n + f.bytes, 0),
      format,
      formatVersion: 1,
      sourceProjectId,
      sourceVersion,
      sourceDigest: sourceVersion,
      projectId,
      name: 'CY 历史导入（只读）',
      snapshot,
      report,
      createdByUserId: scope.userId,
    })
    const saved = await readSnapshot(options, scope, projectId, id)
    if (!saved || digestJson(saved) !== report.snapshotDigest) throw new Error('CY readback failed')
    return resultOf(unit, reader, id, status)
  }
}
