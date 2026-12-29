import type { DatabaseSync } from 'node:sqlite'
import type { CanvasDocument } from '../canvas/index.ts'
import type { WorkflowDefinition } from '../workflows/types.ts'
import type { AdapterContext } from './adapter-types.ts'
import { safeErrorCode, target } from './adapter-util.ts'
import { ownerNamespaceFor, type MigrationTarget } from './types.ts'
import { deterministicId, digestJson, isRecord, sanitizeValue, sha256, text } from './util.ts'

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

type LegacyRows = { targets: MigrationTarget[]; unmapped: string[] }
function workflowDefinition(row: JsonObject, index: number, unmapped: string[]) {
  let data: unknown = {}
  try {
    data = JSON.parse(sqlText(row.data) || '{}') as unknown
  } catch {
    unmapped.push('workflow_data_unparseable')
  }
  const sanitized = sanitizeValue(data)
  unmapped.push(...sanitized.excludedFields.map((field) => `workflows[${index}].${field}`))

  const legacy = isRecord(sanitized.value) ? sanitized.value : {}
  return { kind: 'canvas-nodes', inputs: [], steps: [], legacy } satisfies WorkflowDefinition & {
    legacy: JsonObject
  }
}

async function importWorkflows(context: AdapterContext, db: DatabaseSync): Promise<LegacyRows> {
  const store = context.deps.workflows
  const rows = db
    .prepare(
      'SELECT id, name, category, description, data, created_at, updated_at FROM [creative_workflows] ORDER BY id',
    )
    .all() as JsonObject[]

  const targets: MigrationTarget[] = []
  const unmapped: string[] = []
  for (const [index, row] of rows.entries()) {
    const definition = workflowDefinition(row, index, unmapped)
    if (!store) continue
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

      unmapped.push(`workflows[${index}].legacy`)
      targets.push(target('workflow', workflowId, existing === null ? 'created' : 'reused', 'retained'))
    } catch (error) {
      unmapped.push(`workflow_write_${safeErrorCode(error)}`)
    }
  }

  return { targets, unmapped }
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

type PromptStore = NonNullable<AdapterContext['deps']['prompts']>
async function ensureCategory(
  store: PromptStore,
  scope: Parameters<PromptStore['listCategories']>[0]['scope'],
  row: JsonObject,
  index: number,
) {
  const categoryCode = `legacy-${sha256(text(row.category, String(row.id))).slice(0, 16)}`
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

  return categoryCode
}

async function importPrompts(context: AdapterContext, db: DatabaseSync): Promise<LegacyRows> {
  const store = context.deps.prompts
  const rows = db
    .prepare(
      'SELECT id, title, cover_url, prompt, tags, category, created_at, updated_at FROM [prompts] ORDER BY id',
    )
    .all() as JsonObject[]

  const targets: MigrationTarget[] = []
  const unmapped: string[] = []
  if (!store) return { targets, unmapped }
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
    workbench: 'ic' as const,
    canManage: true,
  }
  for (const [index, row] of rows.entries()) {
    try {
      const categoryCode = await ensureCategory(store, scope, row, index)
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
      targets.push(target('prompt', entry.id, existing === undefined ? 'created' : 'reused', 'removed'))
    } catch (error) {
      unmapped.push(`prompt_write_${safeErrorCode(error)}`)
    }
  }

  return { targets, unmapped }
}

export async function readAndImportIcRows(context: AdapterContext, db: DatabaseSync) {
  const rows = canvasRows(db)
  const workflows = await importWorkflows(context, db)
  const prompts = await importPrompts(context, db)
  return { rows, workflows, prompts, assets: assetDataSummary(db) }
}
