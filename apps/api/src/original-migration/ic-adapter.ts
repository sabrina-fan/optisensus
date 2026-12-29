import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseCanvasArchiveProjects } from '../canvas-archive-package.ts'
import { importCanvasArchive } from '../canvas-archive-import.ts'
import { parseImportArchive } from '../imports/index.ts'
import type { CanvasDocument, ImportedCanvasProject } from '../canvas/index.ts'
import type { ParsedImportArchive } from '../imports/types.ts'
import type { WorkflowDefinition } from '../workflows/types.ts'
import type { AdapterContext, AdapterMapping, AdapterResult } from './adapter-types.ts'
import { fileOf } from './adapter-types.ts'
import {
  fileOutcomes,
  manifestFile,
  metrics,
  preservedResult,
  referenceDigest,
  safeErrorCode,
  target,
} from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import { ownerNamespaceFor, type MigrationTarget } from './types.ts'
import { deterministicId, digestJson, isRecord, safeFieldPath, sanitizeValue, sha256, text } from './util.ts'

type JsonObject = Record<string, unknown>
type ParsedProjectRow = {
  id: string
  document: CanvasDocument | null
  nodes: number
  connections: number
  storageKeys: string[]
  created: string
  updated: string
}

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

function collectStorageKeys(value: unknown, result: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectStorageKeys(item, result)
    return
  }
  if (!isRecord(value)) return
  for (const [key, child] of Object.entries(value)) {
    if (key === 'storageKey' && typeof child === 'string' && child.length > 0) result.add(child)
    else collectStorageKeys(child, result)
  }
}

function viewportOf(value: unknown): CanvasDocument['viewport'] {
  if (
    isRecord(value) &&
    typeof value.x === 'number' &&
    typeof value.y === 'number' &&
    typeof value.k === 'number'
  ) {
    return { x: value.x, y: value.y, k: value.k > 0 ? value.k : 1 }
  }
  return { x: 0, y: 0, k: 1 }
}

function edgeOf(value: JsonObject, index: number): JsonObject {
  return {
    id: text(value.id, `edge-${index + 1}`),
    fromNodeId: text(value.fromNodeId, `missing-from-${index}`),
    toNodeId: text(value.toNodeId, `missing-to-${index}`),
    ...(typeof value.fromPortId === 'string' ? { fromPortId: value.fromPortId } : {}),
    ...(typeof value.toPortId === 'string' ? { toPortId: value.toPortId } : {}),
    ...(typeof value.referenceOrder === 'number' ? { referenceOrder: value.referenceOrder } : {}),
  }
}

function normalizedCanvas(raw: JsonObject): { document: CanvasDocument; storageKeys: string[] } {
  const sanitized = sanitizeValue(raw).value
  const value = isRecord(sanitized) ? sanitized : {}
  const nodes = Array.isArray(value.nodes) ? value.nodes.filter(isRecord) : []
  const connections = Array.isArray(value.connections) ? value.connections.filter(isRecord) : []
  const keys = new Set<string>()
  for (const node of nodes) collectStorageKeys(node.metadata, keys)
  const backgroundMode = ['dots', 'lines', 'blank'].includes(String(value.backgroundMode))
    ? (value.backgroundMode as CanvasDocument['backgroundMode'])
    : 'lines'
  const document: CanvasDocument = {
    viewport: viewportOf(value.viewport),
    backgroundMode,
    showImageInfo: value.showImageInfo === true,
    nodes: nodes as CanvasDocument['nodes'],
    edges: connections.map(edgeOf) as CanvasDocument['edges'],
    media: [],
    chatSessions: (Array.isArray(value.chatSessions)
      ? value.chatSessions.filter(isRecord)
      : []) as CanvasDocument['chatSessions'],
    activeChatId: typeof value.activeChatId === 'string' ? value.activeChatId : null,
    agentConfig: isRecord(value.agentConfig) ? (value.agentConfig as CanvasDocument['agentConfig']) : null,
    autoTitlePending: value.autoTitlePending === true,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
  return { document, storageKeys: [...keys].sort() }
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

function canvasProjectRow(row: JsonObject, index: number): ParsedProjectRow {
  const id = text(row.id, `row-${index + 1}`)
  const created = text(row.created_at, '1970-01-01T00:00:00.000Z')
  const updated = text(row.updated_at, created)
  if (typeof row.deleted_at === 'string' && row.deleted_at.length > 0) {
    return { id, document: null, nodes: 0, connections: 0, storageKeys: [], created, updated }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(sqlText(row.project_data)) as unknown
  } catch {
    parsed = null
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) {
    return { id, document: null, nodes: 0, connections: 0, storageKeys: [], created, updated }
  }
  const normalized = normalizedCanvas(parsed)
  return {
    id,
    document: normalized.document,
    nodes: normalized.document.nodes.length,
    connections: normalized.document.edges.length,
    storageKeys: normalized.storageKeys,
    created,
    updated,
  }
}

function canvasRows(db: DatabaseSync): ParsedProjectRow[] {
  const rows = db
    .prepare('SELECT id, project_data, created_at, updated_at, deleted_at FROM [canvas_projects] ORDER BY id')
    .all() as JsonObject[]
  return rows.map(canvasProjectRow)
}

function sqlText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8')
  if (value === null || value === undefined) return ''
  return JSON.stringify(value) ?? ''
}

async function importCompleteCanvases(input: {
  context: AdapterContext
  rows: readonly ParsedProjectRow[]
  seed: string
}): Promise<{ projects: ImportedCanvasProject[]; created: boolean } | null> {
  const { context, rows } = input
  const canvas = context.deps.canvas
  if (canvas === undefined) return null
  const complete = rows.filter((row) => row.document !== null && row.storageKeys.length === 0)
  if (complete.length === 0) return null
  const ids = projectIds(input.seed, complete.length)
  const existing = await Promise.all(
    ids.map((id) =>
      canvas
        .open({
          scope: {
            workspaceId: context.scope.workspaceId,
            ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
            workbench: 'ic',
          },
          projectId: id,
        })
        .catch(() => null),
    ),
  )
  if (existing.every((item) => item !== null)) {
    return {
      created: false,
      projects: complete.map((row, index) => ({
        sourceId: row.id,
        name: text(row.document && (row.document as unknown as JsonObject).title, `canvas-${index + 1}`),
        createdAt: row.created,
        updatedAt: row.updated,
        document: row.document!,
      })),
    }
  }
  if (existing.some((item) => item !== null)) return null
  const projects = complete.map((row, index) => ({
    sourceId: row.id,
    name: `migrated-canvas-${index + 1}`,
    createdAt: row.created,
    updatedAt: row.updated,
    document: row.document!,
  }))
  await canvas.importArchive({
    scope: {
      workspaceId: context.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
      workbench: 'ic',
    },
    projects: projects.map((project, index) => ({ id: ids[index]!, project })),
  })
  return { projects, created: true }
}

async function importWorkflows(
  context: AdapterContext,
  db: DatabaseSync,
): Promise<{
  mappings: AdapterMapping[]
  targets: MigrationTarget[]
  mapped: number
  unmapped: string[]
}> {
  const store = context.deps.workflows
  const rows = db
    .prepare(
      'SELECT id, name, category, description, data, created_at, updated_at FROM [creative_workflows] ORDER BY id',
    )
    .all() as JsonObject[]
  const mappings: AdapterMapping[] = []
  const targets: MigrationTarget[] = []
  const unmapped: string[] = []
  let mapped = 0
  for (const [index, row] of rows.entries()) {
    let data: unknown = {}
    try {
      data = JSON.parse(sqlText(row.data) || '{}') as unknown
    } catch {
      unmapped.push('workflow_data_unparseable')
    }
    const sanitized = sanitizeValue(data)
    unmapped.push(...sanitized.excludedFields.map((field) => `workflows[${index}].${field}`))
    if (store === undefined) continue
    const legacy = isRecord(sanitized.value) ? sanitized.value : {}
    const definition = {
      kind: 'canvas-nodes',
      inputs: [],
      steps: [],
      legacy,
    } as unknown as WorkflowDefinition
    const workflowId = deterministicId('wfl', digestJson({ id: row.id, name: row.name }), 20)
    const versionId = deterministicId('wfv', digestJson({ workflowId, definition }), 20)
    try {
      const scope = {
        workspaceId: context.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
        projectId: deterministicId('prj', sha256('ic-workflows'), 20),
        workbench: 'ic' as const,
      }
      const existing = await store.findWorkflow(scope, workflowId)
      if (existing === null) {
        await store.createWorkflow({
          workflowId,
          versionId,
          scope,
          kind: 'canvas-nodes',
          name: text(row.name, `workflow-${index + 1}`),
          userId: context.scope.userId,
          definition,
          definitionHash: digestJson(definition),
          now: context.now,
        })
      }
      mapped += 1
      unmapped.push(`workflows[${index}].legacy`)
      mappings.push({
        sourceKey: manifestFile(context.unit).sourceKey,
        targetKind: 'workflow',
        targetId: workflowId,
        status: existing === null ? 'created' : 'reused',
        reasonCodes: ['LEGACY_PAYLOAD_PRESERVED'],
      })
      targets.push(target('workflow', workflowId, existing === null ? 'created' : 'reused', 'retained'))
    } catch (error) {
      unmapped.push(`workflow_write_${safeErrorCode(error)}`)
    }
  }
  return { mappings, targets, mapped, unmapped }
}

function promptTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  if (typeof value !== 'string' || value.length === 0) return []
  try {
    const parsed = JSON.parse(value) as unknown
    if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return []
}

function safeCoverUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const parsed = new URL(value)
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.username === '' &&
      parsed.password === '' &&
      parsed.search === '' &&
      parsed.hash === ''
    )
      return parsed.toString()
  } catch {
    return null
  }
  return null
}

async function importPrompts(
  context: AdapterContext,
  db: DatabaseSync,
): Promise<{
  mappings: AdapterMapping[]
  targets: MigrationTarget[]
  mapped: number
  unmapped: string[]
}> {
  const store = context.deps.prompts
  const rows = db
    .prepare(
      'SELECT id, title, cover_url, prompt, tags, category, created_at, updated_at FROM [prompts] ORDER BY id',
    )
    .all() as JsonObject[]
  const mappings: AdapterMapping[] = []
  const targets: MigrationTarget[] = []
  const unmapped: string[] = []
  let mapped = 0
  if (store === undefined) return { mappings, targets, mapped, unmapped }
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
    workbench: 'ic' as const,
    canManage: true,
  }
  for (const [index, row] of rows.entries()) {
    const categoryCode = `legacy-${sha256(text(row.category, String(row.id))).slice(0, 16)}`
    try {
      const categories = await store.listCategories({ scope })
      if (!categories.some((category) => category.code === categoryCode)) {
        await store.createCategory({
          scope,
          code: categoryCode,
          name: text(row.category, `legacy-${index + 1}`),
          description: 'Original migration prompt category',
          sourceKind: 'custom',
          sourceUrl: null,
          enabled: true,
        })
      }
      const title = text(row.title, `prompt-${index + 1}`)
      const promptText = text(row.prompt, '')
      const listed = await store.listPrompts({
        scope,
        query: { category: categoryCode, tags: [], excludeCategories: [], page: 1, pageSize: 100 },
      })
      const existing = listed.items.find((item) => item.title === title && item.promptText === promptText)
      const entry =
        existing ??
        (await store.createPrompt({
          scope,
          categoryCode,
          title,
          promptText,
          tags: promptTags(row.tags),
          coverUrl: safeCoverUrl(row.cover_url),
        }))
      mapped += 1
      mappings.push({
        sourceKey: manifestFile(context.unit).sourceKey,
        targetKind: 'prompt',
        targetId: entry.id,
        status: existing === undefined ? 'created' : 'reused',
        reasonCodes: ['LEGACY_PROMPT_MAPPED'],
      })
      targets.push(target('prompt', entry.id, existing === undefined ? 'created' : 'reused', 'removed'))
    } catch (error) {
      unmapped.push(`prompt_write_${safeErrorCode(error)}`)
    }
  }
  return { mappings, targets, mapped, unmapped }
}

function assetDataSummary(db: DatabaseSync): {
  count: number
  digest: string
  excluded: string[]
  storageKeys: string[]
} {
  const row = db.prepare('SELECT asset_data FROM [user_configs] ORDER BY user_id LIMIT 1').get() as
    | JsonObject
    | undefined
  if (row === undefined || typeof row.asset_data !== 'string')
    return { count: 0, digest: '', excluded: [], storageKeys: [] }
  try {
    const parsed = sanitizeValue(JSON.parse(row.asset_data) as unknown)
    const keys = new Set<string>()
    if (isRecord(parsed.value) && Array.isArray(parsed.value.assets)) {
      for (const asset of parsed.value.assets) collectStorageKeys(asset, keys)
    }
    const assets =
      isRecord(parsed.value) && Array.isArray(parsed.value.assets) ? parsed.value.assets.length : 0
    return {
      count: assets,
      digest: digestJson(parsed.value),
      excluded: [...parsed.excludedFields],
      storageKeys: [...keys].sort(),
    }
  } catch {
    return {
      count: 0,
      digest: sha256(row.asset_data),
      excluded: ['asset_data_unparseable'],
      storageKeys: [],
    }
  }
}

async function importIcZip(context: AdapterContext): Promise<AdapterResult> {
  const file = fileOf(context.unit)
  const bytes = await readVerifiedSourceFile(file)
  const parsed = parseImportArchive(bytes, {
    workbench: 'ic',
    fileName: 'archive.zip',
    includeAccountData: false,
  })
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
  if (!parsed.report.ready) {
    const reasons = [
      ...new Set(parsed.report.findings.filter((item) => item.severity === 'error').map((item) => item.code)),
    ]
    return preservedResult({
      unit: context.unit,
      metrics: metricsValue,
      missingReferenceDigests: missing,
      unmappedFields: unmapped,
      reasonCodes: reasons.length > 0 ? reasons : ['ARCHIVE_NOT_READY'],
    })
  }
  const conversion = canvasConversionArchive(parsed)
  unmapped.push(...conversion.unmapped)
  const converted = parseCanvasArchiveProjects(conversion.parsed)
  if (!converted.ok) {
    return preservedResult({
      unit: context.unit,
      metrics: metricsValue,
      missingReferenceDigests: missing,
      unmappedFields: unmapped,
      reasonCodes: [converted.finding.code],
    })
  }
  const { canvas, asset, platform } = context.deps
  if (canvas === undefined || asset === undefined) {
    return preservedResult({
      unit: context.unit,
      metrics: metricsValue,
      missingReferenceDigests: missing,
      unmappedFields: unmapped,
      reasonCodes: ['STORE_UNAVAILABLE'],
    })
  }
  const seed = file.sourceKey
  const expectedIds = projectIds(seed, converted.projects.length)
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
    workbench: 'ic' as const,
  }
  const existing = await Promise.all(
    expectedIds.map((projectId) => canvas.open({ scope, projectId }).catch(() => null)),
  )
  const reused = existing.every((item) => item !== null)
  if (!reused && existing.some((item) => item !== null)) {
    return preservedResult({
      unit: context.unit,
      metrics: metricsValue,
      missingReferenceDigests: missing,
      unmappedFields: unmapped,
      reasonCodes: ['PARTIAL_CANVAS_TARGET_RETAINED'],
    })
  }
  let projects = existing
  if (!reused) {
    try {
      projects = await importCanvasArchive(
        {
          scope: {
            workspaceId: context.scope.workspaceId,
            ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
          },
          parsed,
          projects: converted.projects,
          caller: {
            ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
            actorId: context.scope.userId,
          },
          idFactory: idFactory(seed),
          uploadPart: platform.uploadPart,
        },
        { canvasStore: canvas, assetStore: asset, platform, uploadPart: platform.uploadPart },
      )
    } catch (error) {
      return preservedResult({
        unit: context.unit,
        metrics: metricsValue,
        missingReferenceDigests: missing,
        unmappedFields: unmapped,
        reasonCodes: [safeErrorCode(error), 'ORIGINAL_RETAINED'],
      })
    }
  }
  const createdTargets = projects
    .filter((project) => project !== null)
    .map((project, index) =>
      target('canvas_project', expectedIds[index]!, reused ? 'reused' : 'created', 'removed'),
    )
  const mappings = createdTargets.map((item) => ({
    sourceKey: file.sourceKey,
    targetKind: item.kind,
    targetId: item.id,
    status: item.status,
    reasonCodes: [
      'CANVAS_ARCHIVE_MAPPED',
      ...(conversion.unmapped.length > 0 ? ['LEGACY_DIRECTOR_METADATA_RAW_ONLY'] : []),
    ],
  }))
  const nodes = projects.reduce((total, project) => total + (project?.document.nodes.length ?? 0), 0)
  const edges = projects.reduce((total, project) => total + (project?.document.edges.length ?? 0), 0)
  const finalMetrics = { ...metricsValue, nodes, connections: edges }
  return {
    status: 'mapped',
    metrics: finalMetrics,
    targets: createdTargets,
    mappings,
    fileOutcomes: fileOutcomes(context.unit, 'mapped', ['CANVAS_ARCHIVE_MAPPED']),
    missingReferenceDigests: missing,
    unmappedFields: unmapped,
    reasonCodes: ['CANVAS_ARCHIVE_MAPPED'],
    originalPreserved: true,
  }
}

async function importIcSqlite(context: AdapterContext): Promise<AdapterResult> {
  const file = fileOf(context.unit)
  const bytes = await readVerifiedSourceFile(file)
  const temporary = await mkdtemp(join(context.paths.objectStoreDir, 'sqlite-'))
  const copy = join(temporary, 'source.sqlite')
  let db: DatabaseSync | undefined
  try {
    await writeFile(copy, bytes, { mode: 0o600 })
    db = new DatabaseSync(copy, { readOnly: true })
    const rows = canvasRows(db)
    const valid = rows.filter((row) => row.document !== null)
    const workflows = await importWorkflows(context, db)
    const prompts = await importPrompts(context, db)
    const assets = assetDataSummary(db)
    const missing = [...new Set([...valid.flatMap((row) => row.storageKeys), ...assets.storageKeys])]
      .sort()
      .map(referenceDigest)
    const candidateTargets: MigrationTarget[] = []
    const mappings: AdapterMapping[] = []
    const unmapped = [...workflows.unmapped, ...prompts.unmapped, ...assets.excluded]
    for (const row of valid) {
      const candidate = {
        sourceId: row.id,
        document: row.document,
        missingStorageKeyDigests: row.storageKeys.map(referenceDigest),
        complete: row.storageKeys.length === 0,
      }
      const candidateBytes = Buffer.from(JSON.stringify(candidate))
      await context.artifacts.put('sanitized', candidateBytes, false)
      const candidateId = deterministicId('cand', digestJson(candidate), 24)
      candidateTargets.push(target('canvas_candidate', candidateId, 'candidate', 'not_applicable'))
      mappings.push({
        sourceKey: file.sourceKey,
        targetKind: 'canvas_candidate',
        targetId: candidateId,
        status: 'candidate',
        reasonCodes:
          row.storageKeys.length === 0
            ? ['CANVAS_CANDIDATE_COMPLETE']
            : ['MISSING_MEDIA_REFERENCE', 'NOT_ACTIVATED'],
      })
    }
    const completeRows = rows.filter((row) => row.document !== null && row.storageKeys.length === 0)
    const imported = await importCompleteCanvases({ context, rows: completeRows, seed: file.sourceKey })
    if (imported !== null) {
      for (const [index] of imported.projects.entries()) {
        const id = projectIds(file.sourceKey, completeRows.length)[index]!
        candidateTargets.push(
          target('canvas_project', id, imported.created ? 'created' : 'reused', 'removed'),
        )
        mappings.push({
          sourceKey: file.sourceKey,
          targetKind: 'canvas_project',
          targetId: id,
          status: imported.created ? 'created' : 'reused',
          reasonCodes: ['COMPLETE_CANVAS_IMPORTED'],
        })
      }
    }
    mappings.push(...workflows.mappings, ...prompts.mappings)
    candidateTargets.push(...workflows.targets, ...prompts.targets)
    const reasons = ['CANVAS_CANDIDATES_PRESERVED', 'MISSING_MEDIA_NOT_FABRICATED']
    if (workflows.mapped < 3 || prompts.mapped < 1) reasons.push('PARTIAL_DOMAIN_MAPPING')
    return {
      status: 'raw_preserved',
      metrics: metrics([
        ['canvas_rows', rows.length],
        ['canvas_valid', valid.length],
        ['canvas_empty_or_deleted', rows.length - valid.length],
        ['nodes', valid.reduce((total, row) => total + row.nodes, 0)],
        ['connections', valid.reduce((total, row) => total + row.connections, 0)],
        ['missing_reference_keys', missing.length],
        ['workflows_mapped', workflows.mapped],
        ['prompts_mapped', prompts.mapped],
        ['asset_entries', assets.count],
      ]),
      targets: candidateTargets,
      mappings,
      fileOutcomes: fileOutcomes(context.unit, 'raw_preserved', reasons),
      missingReferenceDigests: missing,
      unmappedFields: [...new Set([...unmapped, 'asset_data'])].sort(),
      reasonCodes: reasons,
      originalPreserved: true,
    }
  } catch (error) {
    return preservedResult({ unit: context.unit, reasonCodes: [safeErrorCode(error), 'ORIGINAL_RETAINED'] })
  } finally {
    db?.close()
    await rm(temporary, { recursive: true, force: true })
  }
}

export async function runIcAdapter(context: AdapterContext): Promise<AdapterResult> {
  if (context.unit.kind === 'ic-zip') return importIcZip(context)
  if (context.unit.kind === 'ic-sqlite') return importIcSqlite(context)
  return preservedResult({ unit: context.unit, reasonCodes: ['UNSUPPORTED_IC_SOURCE'] })
}
