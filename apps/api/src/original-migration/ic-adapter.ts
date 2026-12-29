import { selectIcOwner, type IcSourcePolicy } from './ic-source-identity.ts'
import { withIcSnapshot } from './ic-snapshot.ts'
import { parseCanvasArchiveProjects } from '../canvas-archive-package.ts'
import { importCanvasArchive } from '../canvas-archive-import.ts'
import { parseImportArchive } from '../imports/index.ts'
import type { CanvasProject, ImportedCanvasProject } from '../canvas/index.ts'
import type { ParsedImportArchive } from '../imports/types.ts'
import { readAndImportIcRows } from './ic-sqlite.ts'
import type { AdapterContext, AdapterMapping, AdapterResult } from './adapter-types.ts'
import { fileOf } from './adapter-types.ts'
import {
  fileOutcomes,
  metrics,
  preservedResult,
  referenceDigest,
  safeErrorCode,
  target,
} from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import { ownerNamespaceFor, type MigrationTarget } from './types.ts'
import { deterministicId, digestJson, isRecord, safeFieldPath, sha256 } from './util.ts'

function idFactory(seed: string) {
  const counters = new Map<string, number>()
  return (prefix: string): string => {
    const index = counters.get(prefix) ?? 0
    counters.set(prefix, index + 1)
    return `${prefix}_${sha256(`${seed}\u0000${prefix}\u0000${index}`).slice(0, 20)}`
  }
}

function projectIds(seed: string, count: number): string[] {
  const factory = idFactory(seed)
  return Array.from({ length: count }, () => factory('prj'))
}

function canvasConversionArchive(parsed: ParsedImportArchive): {
  parsed: ParsedImportArchive
  unmapped: string[]
} {
  const unmapped: string[] = []
  const projects = parsed.projects.map((project, projectIndex) => {
    const snapshot = isRecord(project.snapshot) ? project.snapshot : {}
    if (!Array.isArray(snapshot.nodes)) return project
    const nodes = (snapshot.nodes as readonly unknown[]).map((node, nodeIndex) => {
      if (!isRecord(node) || !isRecord(node.metadata) || !('directorProject' in node.metadata)) {
        return node
      }
      const metadata = { ...node.metadata }
      delete metadata.directorProject
      unmapped.push(`projects[${projectIndex}].nodes[${nodeIndex}].metadata.directorProject`)
      return { ...node, metadata }
    })
    return { ...project, snapshot: { ...snapshot, nodes } }
  })
  return { parsed: { ...parsed, projects }, unmapped }
}

type CanvasStore = NonNullable<AdapterContext['deps']['canvas']>
type SqliteRows = Awaited<ReturnType<typeof readAndImportIcRows>>
type CanvasRow = SqliteRows['rows'][number]

function canvasScope(context: AdapterContext) {
  return {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
    workbench: 'ic' as const,
  }
}

async function existingProjects(canvas: CanvasStore, scope: ReturnType<typeof canvasScope>, ids: string[]) {
  const projects = await Promise.all(
    ids.map((projectId) => canvas.open({ scope, projectId }).catch(() => null)),
  )
  if (projects.every((project) => project !== null)) return { state: 'reused' as const, projects }
  return { state: projects.some((project) => project !== null) ? ('partial' as const) : ('empty' as const) }
}

function mapping(sourceKey: string, item: MigrationTarget, reasonCodes: string[]): AdapterMapping {
  return { sourceKey, targetKind: item.kind, targetId: item.id, status: item.status, reasonCodes }
}

function archiveDetails(parsed: ParsedImportArchive) {
  const missing = parsed.report.missingMedia.map((item) =>
    referenceDigest(item.storageKey ?? item.expectedPath),
  )
  const unmapped = parsed.report.unparseableFields.map((item) =>
    safeFieldPath(`${item.location}.${item.field}`),
  )
  const metricsValue = metrics([
    ['archives', 1],
    ['projects', parsed.projects.length],
    ['media', parsed.projects.reduce((total, project) => total + project.media.length, 0)],
    ['missing_media', parsed.report.missingMedia.length],
  ])

  return { metrics: metricsValue, missingReferenceDigests: missing, unmappedFields: unmapped }
}

function archiveErrors(parsed: ParsedImportArchive) {
  const errors = parsed.report.findings.filter((item) => item.severity === 'error')
  return errors.length ? [...new Set(errors.map((item) => item.code))] : ['ARCHIVE_NOT_READY']
}

// 来源核验由入口完成。拆出的单画布只派生目标 ID，映射始终关联原件。
export async function importVerifiedIcZip(
  context: AdapterContext,
  bytes: Buffer,
  seed: string,
): Promise<AdapterResult> {
  const parsed = parseImportArchive(bytes, {
    workbench: 'ic',
    fileName: 'archive.zip',
    includeAccountData: false,
  })

  const details = archiveDetails(parsed)
  const preserve = (...reasonCodes: string[]) =>
    preservedResult({ unit: context.unit, ...details, reasonCodes })
  if (!parsed.report.ready) return preserve(...archiveErrors(parsed))
  const conversion = canvasConversionArchive(parsed)
  details.unmappedFields.push(...conversion.unmapped)
  const converted = parseCanvasArchiveProjects(conversion.parsed)
  if (!converted.ok) return preserve(converted.finding.code)
  const { canvas, asset, platform } = context.deps
  if (!canvas || !asset) return preserve('STORE_UNAVAILABLE')
  const scope = canvasScope(context)
  const ids = projectIds(seed, converted.projects.length)
  const existing = await existingProjects(canvas, scope, ids)
  if (existing.state === 'partial') return preserve('PARTIAL_CANVAS_TARGET_RETAINED')
  let projects: CanvasProject[]
  if (existing.state === 'reused') projects = existing.projects
  else {
    try {
      projects = await importCanvasArchive(
        {
          scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace },
          parsed,
          projects: converted.projects,
          caller: { ownerNamespace: scope.ownerNamespace, actorId: context.scope.userId },
          idFactory: idFactory(seed),
          uploadPart: platform.uploadPart,
        },
        { canvasStore: canvas, assetStore: asset, platform, uploadPart: platform.uploadPart },
      )
    } catch (error) {
      return preserve(safeErrorCode(error), 'ORIGINAL_RETAINED')
    }
  }
  const status = existing.state === 'reused' ? 'reused' : 'created'
  const targets = projects.map((_, index) => target('canvas_project', ids[index]!, status, 'removed'))
  return archiveResult(context, details, targets, projects, conversion.unmapped.length > 0)
}

function archiveResult(
  context: AdapterContext,
  details: ReturnType<typeof archiveDetails>,
  targets: MigrationTarget[],
  projects: CanvasProject[],
  hasDirectorMetadata: boolean,
): AdapterResult {
  const file = fileOf(context.unit)
  const reasons = ['CANVAS_ARCHIVE_MAPPED']
  if (hasDirectorMetadata) reasons.push('LEGACY_DIRECTOR_METADATA_RAW_ONLY')
  return {
    ...details,
    status: 'mapped',
    targets,
    mappings: targets.map((item) => mapping(file.sourceKey, item, reasons)),
    metrics: {
      ...details.metrics,
      nodes: projects.reduce((n, p) => n + p.document.nodes.length, 0),
      connections: projects.reduce((n, p) => n + p.document.edges.length, 0),
    },
    fileOutcomes: fileOutcomes(context.unit, 'mapped', ['CANVAS_ARCHIVE_MAPPED']),
    reasonCodes: ['CANVAS_ARCHIVE_MAPPED'],
    originalPreserved: true,
  }
}

async function importCompleteCanvases(context: AdapterContext, rows: CanvasRow[], bindingKey: string) {
  const canvas = context.deps.canvas
  const complete = rows.filter((row) => row.storageKeys.length === 0)
  if (!canvas || !complete.length) return []
  const key = fileOf(context.unit).sourceKey
  const ids = projectIds(bindingKey ? digestJson([key, bindingKey]) : key, complete.length)
  const scope = canvasScope(context)
  const existing = await existingProjects(canvas, scope, ids)
  if (existing.state === 'partial') return []
  if (existing.state === 'empty') {
    const projects: ImportedCanvasProject[] = complete.map((row, index) => ({
      sourceId: row.id,
      name: `migrated-canvas-${index + 1}`,
      createdAt: row.created,
      updatedAt: row.updated,
      document: row.document!,
    }))
    await canvas.importArchive({
      scope,
      projects: projects.map((project, index) => ({ id: ids[index]!, project })),
    })
  }
  return ids.map((id) =>
    target('canvas_project', id, existing.state === 'empty' ? 'created' : 'reused', 'removed'),
  )
}

async function sqliteTargets(
  context: AdapterContext,
  valid: CanvasRow[],
  { workflows, prompts, source }: SqliteRows,
) {
  const targets: MigrationTarget[] = []
  const mappings: AdapterMapping[] = []
  const sourceKey = fileOf(context.unit).sourceKey
  function add(item: MigrationTarget, ...reasonCodes: string[]) {
    targets.push(item)
    mappings.push(mapping(sourceKey, item, reasonCodes))
  }
  for (const row of valid) {
    const candidate = {
      sourceId: row.id,
      ...(source.bindingKey ? { sourceBinding: source.bindingKey } : {}),
      document: row.document,
      missingStorageKeyDigests: row.storageKeys.map(referenceDigest),
      complete: row.storageKeys.length === 0,
    }
    const candidateBytes = Buffer.from(JSON.stringify(candidate))
    await context.artifacts.put('sanitized', candidateBytes, false)
    const candidateId = deterministicId('cand', digestJson(candidate), 24)

    const item = target('canvas_candidate', candidateId, 'candidate', 'not_applicable')
    if (candidate.complete) add(item, 'CANVAS_CANDIDATE_COMPLETE')
    else add(item, 'MISSING_MEDIA_REFERENCE', 'NOT_ACTIVATED')
  }
  for (const item of await importCompleteCanvases(context, valid, source.bindingKey))
    add(item, 'COMPLETE_CANVAS_IMPORTED')
  for (const item of workflows.targets) add(item, 'WORKFLOW_LEGACY_DEFINITION_RETAINED')
  for (const item of prompts.targets) add(item, 'LEGACY_PROMPT_MAPPED')
  return { targets, mappings }
}

async function sqliteResult(context: AdapterContext, data: SqliteRows): Promise<AdapterResult> {
  const { rows, workflows, prompts, assets } = data
  const valid = rows.filter((row) => row.document !== null)
  const missing = [...new Set([...valid.flatMap((row) => row.storageKeys), ...assets.storageKeys])]
    .sort()
    .map(referenceDigest)
  const unmapped = [...workflows.unmapped, ...prompts.unmapped, ...assets.excluded]
  const { targets, mappings } = await sqliteTargets(context, valid, data)
  const reasons = ['CANVAS_CANDIDATES_PRESERVED', 'MISSING_MEDIA_NOT_FABRICATED', ...data.source.reasons]
  if (workflows.targets.length) reasons.push('WORKFLOW_LEGACY_DEFINITION_RETAINED')
  if (
    workflows.count &&
    context.deps.access &&
    !context.projectMappings.some(
      (m) => m.workbench === 'ic' && m.sourceKind === 'ic-sqlite' && m.sourceProjectId === context.unit.id,
    )
  )
    reasons.push('WORKFLOW_PROJECT_MAPPING_MISSING')
  if (workflows.targets.length < workflows.count || prompts.targets.length < prompts.count)
    reasons.push('PARTIAL_DOMAIN_MAPPING')
  return {
    status: 'raw_preserved',
    metrics: {
      ...data.source.counts,
      ...metrics([
        ['canvas_rows', rows.length],
        ['canvas_valid', valid.length],
        ['canvas_empty_or_deleted', rows.length - valid.length],
        ['nodes', valid.reduce((total, row) => total + row.nodes, 0)],
        ['connections', valid.reduce((total, row) => total + row.connections, 0)],
        ['missing_reference_keys', missing.length],
        ['workflows_source', workflows.count],
        ['workflows_retained', workflows.targets.length],
        ['workflows_mapped', 0],
        ['prompts_mapped', prompts.targets.length],
        ['asset_entries', assets.count],
      ]),
    },
    targets,
    mappings,
    fileOutcomes: fileOutcomes(context.unit, 'raw_preserved', reasons),
    missingReferenceDigests: missing,
    unmappedFields: [...new Set([...unmapped, 'asset_data'])].sort(),
    reasonCodes: reasons,
    originalPreserved: true,
  }
}

async function importIcSqlite(context: AdapterContext, policy?: IcSourcePolicy): Promise<AdapterResult> {
  const file = fileOf(context.unit)
  const bytes = await readVerifiedSourceFile(file)
  try {
    return await withIcSnapshot(context, bytes, async (db) => {
      const owner = await selectIcOwner(db, context, policy, false)
      if ('retained' in owner) return owner.retained
      return sqliteResult(context, await readAndImportIcRows(context, owner.selection))
    })
  } catch (error) {
    return preservedResult({ unit: context.unit, reasonCodes: [safeErrorCode(error), 'ORIGINAL_RETAINED'] })
  }
}

export async function runIcAdapter(context: AdapterContext): Promise<AdapterResult> {
  if (context.unit.kind === 'ic-zip') {
    const file = fileOf(context.unit)
    return importVerifiedIcZip(context, await readVerifiedSourceFile(file), file.sourceKey)
  }
  if (context.unit.kind === 'ic-sqlite') return importIcSqlite(context)
  return preservedResult({ unit: context.unit, reasonCodes: ['UNSUPPORTED_IC_SOURCE'] })
}

export function createIcSqliteAdapter(policy: IcSourcePolicy) {
  return (context: AdapterContext) => importIcSqlite(context, policy)
}
