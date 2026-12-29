import type {
  GraphEdge,
  GraphNode,
  ScriptRow,
  ScriptSettings,
  ScriptSnapshot,
  ScriptVideoCopyRecord,
  ScriptVideoVersionRecord,
} from '../script-video/types.ts'
import type { AdapterContext, AdapterResult } from './adapter-types.ts'
import { manifestFile, metrics, preservedResult, safeErrorCode, target } from './adapter-util.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import { ownerNamespaceFor } from './types.ts'
import { deterministicId, digestJson, isRecord, recordArray, sanitizeValue, sha256, text } from './util.ts'

type JsonObject = Record<string, unknown>

function parseObject(bytes: Buffer): JsonObject | null {
  try {
    const parsed = JSON.parse(bytes.toString('utf8')) as unknown
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function positiveNumber(value: unknown, fallback: number): number {
  const numeric = typeof value === 'string' ? Number(value) : value
  return typeof numeric === 'number' && Number.isFinite(numeric) && numeric > 0 ? numeric : fallback
}

function defaultSettings(): ScriptSettings {
  return {
    shootingRequirements: '',
    aiStoryboard: false,
    autoGenerate: false,
    storyboardProfileKey: null,
    videoProfileKey: null,
    videoQuality: '720p',
    videoGenerateAudio: false,
    videoWorkflowRef: null,
  }
}

function normalizedGraph(
  project: JsonObject,
  unmapped: string[],
): {
  rows: ScriptRow[]
  nodes: GraphNode[]
  edges: GraphEdge[]
} {
  const rawNodes = recordArray(project.nodes)
  const rawConnections = recordArray(project.connections)
  let rowIndex = 0
  const nodes: GraphNode[] = rawNodes.map((node, index) => {
    const metadataResult = sanitizeValue(isRecord(node.metadata) ? node.metadata : {})
    unmapped.push(...metadataResult.excludedFields.map((field) => `nodes[${index}].metadata.${field}`))
    const metadata = isRecord(metadataResult.value) ? metadataResult.value : {}
    const sourceType = text(node.type, 'text')
    const kind: GraphNode['kind'] = sourceType === 'video' ? 'video' : 'text'
    const content = text(metadata.content ?? node.content, '')
    const role: GraphNode['role'] =
      kind === 'video' ? 'video' : text(node.id, '').includes('prompt') ? 'prompt' : 'source'
    return {
      id: text(node.id, `node-${index + 1}`),
      kind,
      role,
      title: text(node.title, `node-${index + 1}`),
      content,
      rowIndex: kind === 'text' ? rowIndex++ : index,
      metadata,
    }
  })
  const rows: ScriptRow[] = nodes
    .filter((node) => node.kind === 'text' && node.role !== 'prompt')
    .map((node, index) => ({
      index: index + 1,
      itemKey: String(index + 1).padStart(2, '0'),
      text: node.content,
      title: node.title,
      ratio: '9:16',
      seconds: positiveNumber(node.metadata.seconds, 3),
      spoken: node.content.length,
      secondsValid: true,
      warning: null,
    }))
  const edges: GraphEdge[] = rawConnections.map((connection, index) => ({
    id: text(connection.id, `edge-${index + 1}`),
    from: text(connection.fromNodeId ?? connection.from, `missing-from-${index}`),
    to: text(connection.toNodeId ?? connection.to, `missing-to-${index}`),
    referenceOrder: typeof connection.referenceOrder === 'number' ? connection.referenceOrder : index,
  }))
  return { rows, nodes, edges }
}

const mappedFields = new Set(['id', 'title', 'createdAt', 'updatedAt', 'nodes', 'connections'])

function unmappedFields(data: JsonObject, project: JsonObject) {
  const unmapped: string[] = []
  for (const key of Object.keys(project)) if (!mappedFields.has(key)) unmapped.push(`project.${key}`)
  for (const key of Object.keys(data)) if (key !== 'project' && key !== 'files') unmapped.push(key)
  return unmapped
}

type ScriptCopy = { copy: ScriptVideoCopyRecord; version: ScriptVideoVersionRecord }

function prepareCopy(
  context: AdapterContext,
  sourceKey: string,
  project: JsonObject,
  rows: ScriptRow[],
): ScriptCopy {
  const settings = defaultSettings()
  const name = text(project.title, `legacy-script-video-${sourceKey.slice(4, 12)}`)
  const snapshot: ScriptSnapshot = {
    format: 'optisensus.script-video@1',
    name,
    sourceExampleId: null,
    rows,
    settings,
  }
  const snapshotDigest = digestJson(snapshot)
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(context.scope, 'ic'),
    workbench: 'ic' as const,
    projectId: deterministicId('prj', sha256(`script-video-project:${sourceKey}`), 24),
    ownerUserId: context.scope.userId,
  }
  const copyId = deterministicId('svc', sha256(`script-video-copy:${sourceKey}`), 24)
  const createdAt = text(project.createdAt, context.now.toISOString())
  const updatedAt = text(project.updatedAt, createdAt)
  const copy: ScriptVideoCopyRecord = {
    id: copyId,
    scope,
    requestKey: `legacy-script-video:${sourceKey}`,
    requestHash: snapshotDigest,
    sourceExampleId: null,
    name,
    latestVersion: 1,
    createdByUserId: context.scope.userId,
    createdAt,
    updatedAt,
  }
  const version: ScriptVideoVersionRecord = {
    id: deterministicId('svv', sha256(`${copyId}:1`), 24),
    scope,
    copyId,
    version: 1,
    name,
    sourceExampleId: null,
    snapshot,
    snapshotDigest,
    createdByUserId: context.scope.userId,
    createdAt,
  }
  return { copy, version }
}

async function saveCopy(
  store: AdapterContext['deps']['scriptVideo'],
  { copy, version }: ScriptCopy,
  unmapped: string[],
): Promise<'created' | 'reused' | 'candidate'> {
  if (!store) return 'candidate'
  try {
    const existing = await store.findCopy(copy.scope, copy.id)
    if (existing === null) {
      await store.createCopyWithVersion(copy, version)
      return 'created'
    }
    const first = await store.findVersion(copy.scope, copy.id, 1)
    if (first?.snapshotDigest === version.snapshotDigest) return 'reused'
    unmapped.push('script_video_existing_target_differs')
  } catch (error) {
    unmapped.push(`script_video_write_${safeErrorCode(error)}`)
  }
  return 'candidate'
}

function outcomes(context: AdapterContext, manifestKey: string, copyId: string | undefined) {
  return context.unit.files.map((entry) => {
    if (entry.sourceKey === manifestKey && copyId !== undefined) {
      return {
        sourceKey: entry.sourceKey,
        disposition: 'mapped' as const,
        reasonCodes: ['SCRIPT_VIDEO_MAPPED'],
        targetKind: 'script_video_copy',
        targetId: copyId,
      }
    }
    return {
      sourceKey: entry.sourceKey,
      disposition: 'raw_preserved' as const,
      reasonCodes: ['MEDIA_OR_ATTACHMENT_PRESERVED'],
    }
  })
}

export async function runScriptVideoAdapter(context: AdapterContext): Promise<AdapterResult> {
  const file = manifestFile(context.unit)
  const data = parseObject(await readVerifiedSourceFile(file))
  if (data === null || !isRecord(data.project)) {
    return preservedResult({
      unit: context.unit,
      reasonCodes: ['SCRIPT_VIDEO_UNPARSEABLE', 'ORIGINAL_RETAINED'],
    })
  }
  const project = data.project
  const unmapped = unmappedFields(data, project)
  const graph = normalizedGraph(project, unmapped)
  const records = prepareCopy(context, file.sourceKey, project, graph.rows)
  const status = await saveCopy(context.deps.scriptVideo, records, unmapped)
  const copyId = records.copy.id
  const mapped = status !== 'candidate'
  const reasonCodes = ['SCRIPT_VIDEO_MAPPED', 'ORIGINAL_TOPOLOGY_PRESERVED']
  const manifestMedia = Array.isArray(data.files) ? data.files.length : 0
  const mediaFiles = context.unit.files.filter((entry) =>
    ['mp4', 'mov', 'png', 'jpg', 'jpeg', 'webp'].includes(entry.extension),
  ).length
  return {
    status: mapped ? 'mapped' : 'raw_preserved',
    metrics: metrics([
      ['projects', 1],
      ['nodes', graph.nodes.length],
      ['connections', graph.edges.length],
      ['rows', graph.rows.length],
      ['manifest_media', manifestMedia],
      ['media_files', mediaFiles],
    ]),
    targets: mapped ? [target('script_video_copy', copyId, status, 'retained')] : [],
    mappings: mapped
      ? [
          {
            sourceKey: file.sourceKey,
            targetKind: 'script_video_copy',
            targetId: copyId,
            status,
            reasonCodes: [...reasonCodes],
          },
        ]
      : [],
    fileOutcomes: outcomes(context, file.sourceKey, mapped ? copyId : undefined),
    missingReferenceDigests: [],
    unmappedFields: [...new Set(unmapped)].sort(),
    reasonCodes,
    originalPreserved: true,
  }
}
