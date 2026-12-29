import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buildZip, type ZipEntrySpec } from './imports-zip-builder.mts'
import { CREATED, UPDATED, syntheticBytes, writeBytes, pad } from './original-migration-files.mts'

type JsonObject = Record<string, unknown>

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function icGraph(index: number, nodeCount: number, connectionCount: number) {
  const projectId = `legacy-ic-${pad(index)}`
  const files = Array.from({ length: 4 }, (_, fileIndex) => {
    const image = fileIndex < 2
    const bytes = syntheticBytes(`ic-${index}-${fileIndex}`, image ? 'png' : 'media')
    const extension = image ? 'png' : 'mp4'
    return {
      storageKey: `ic:${index}:${fileIndex}`,
      path: `projects/${projectId}/files/media-${fileIndex}.${extension}`,
      mimeType: image ? 'image/png' : 'video/mp4',
      bytes: bytes.byteLength,
      sha256: sha256Hex(bytes),
      content: bytes,
    }
  })
  const nodes: JsonObject[] = files.map((file, fileIndex) => ({
    id: `node-${index}-${fileIndex}`,
    type: fileIndex < 2 ? 'image' : 'video',
    title: `media-${fileIndex}`,
    position: { x: fileIndex * 360, y: 20 },
    width: 320,
    height: 180,
    metadata: { storageKey: file.storageKey, status: 'success' },
  }))
  for (let nodeIndex = nodes.length; nodeIndex < nodeCount; nodeIndex += 1) {
    nodes.push({
      id: `node-${index}-${nodeIndex}`,
      type: 'text',
      title: `text-${nodeIndex}`,
      position: { x: nodeIndex * 360, y: 240 },
      width: 280,
      height: 160,
      metadata: { content: `Synthetic node ${nodeIndex}`, status: 'success' },
    })
  }
  const connections = Array.from({ length: connectionCount }, (_, edgeIndex) => ({
    id: `edge-${index}-${edgeIndex}`,
    fromNodeId: nodes[edgeIndex % nodes.length]!.id,
    toNodeId: nodes[(edgeIndex + 1) % nodes.length]!.id,
    referenceOrder: edgeIndex,
  }))
  return { projectId, files, nodes, connections }
}

function icZip(index: number, nodeCount: number, connectionCount: number): Buffer {
  const { projectId, files, nodes, connections } = icGraph(index, nodeCount, connectionCount)
  const manifest = {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: CREATED,
    projects: [
      {
        project: {
          id: projectId,
          title: `Synthetic IC project ${index}`,
          createdAt: CREATED,
          updatedAt: UPDATED,
          viewport: { x: 0, y: 0, k: 1 },
          backgroundMode: 'lines',
          showImageInfo: false,
          nodes,
          connections,
          chatSessions: [],
          activeChatId: null,
          agentConfig: { mode: 'api', autoGenerateMedia: false },
          autoTitlePending: false,
          sidePanel: { open: true, width: 280 },
          agentPanel: { open: false, width: 390 },
        },
        files: files.map(({ content: _content, ...file }) => file),
      },
    ],
  }
  const entries: ZipEntrySpec[] = [
    { name: 'projects.json', data: JSON.stringify(manifest) },
    ...files.map((file) => ({ name: file.path, data: file.content })),
  ]
  return buildZip(entries)
}

export async function writeIcZips(root: string): Promise<void> {
  const nodes = [6, 6, 6, 6, 6, 6, 5, 5]
  const connections = [3, 3, 3, 3, 3, 2, 2, 2]
  for (let index = 0; index < 8; index += 1) {
    await writeBytes(
      root,
      `ic/standard-${pad(index + 1)}.zip`,
      icZip(index + 1, nodes[index]!, connections[index]!),
    )
  }
}

function sqliteProject(
  index: number,
  nodeCount: number,
  connectionCount: number,
  storageKeys: readonly string[],
): string {
  const nodes = Array.from({ length: nodeCount }, (_, nodeIndex) => {
    const storageKey = storageKeys[nodeIndex]
    return {
      id: `sql-node-${index}-${nodeIndex}`,
      type: storageKey === undefined ? 'text' : 'image',
      title: `node-${nodeIndex}`,
      position: { x: nodeIndex * 320, y: 0 },
      width: 280,
      height: 160,
      metadata: storageKey === undefined ? { content: `Synthetic ${nodeIndex}` } : { storageKey },
    }
  })
  const connections = Array.from({ length: connectionCount }, (_, edgeIndex) => ({
    id: `sql-edge-${index}-${edgeIndex}`,
    fromNodeId: nodes[edgeIndex % nodes.length]!.id,
    toNodeId: nodes[(edgeIndex + 1) % nodes.length]!.id,
  }))
  return JSON.stringify({
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: false,
    nodes,
    connections,
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
  })
}

function createSchema(db: DatabaseSync) {
  db.exec(`
      CREATE TABLE [canvas_projects] (
        id TEXT PRIMARY KEY,
        project_data TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE TABLE [creative_workflows] (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE [prompts] (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        cover_url TEXT,
        prompt TEXT NOT NULL,
        tags TEXT,
        category TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE [user_configs] (
        user_id TEXT PRIMARY KEY,
        asset_data TEXT NOT NULL
      );
    `)
}

function insertCanvasProjects(db: DatabaseSync) {
  const projectInsert = db.prepare(
    'INSERT INTO [canvas_projects] (id, project_data, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?)',
  )
  const nodeCounts = [6, 6, 6, 5, 5]
  const connectionCounts = [2, 2, 3, 2, 3]
  const keyCounts = [0, 2, 2, 2, 2]
  let keyIndex = 0
  for (let row = 0; row < 5; row += 1) {
    const keys = Array.from({ length: keyCounts[row]! }, () => `sqlite:${keyIndex++}`)
    projectInsert.run(
      `sql-project-${row + 1}`,
      sqliteProject(row + 1, nodeCounts[row]!, connectionCounts[row]!, keys),
      CREATED,
      UPDATED,
      null,
    )
  }
  projectInsert.run('sql-deleted', '{}', CREATED, UPDATED, UPDATED)
}

export async function writeIcSqlite(root: string): Promise<void> {
  const target = join(root, 'ic/legacy-baseline.db')
  await mkdir(dirname(target), { recursive: true })
  const db = new DatabaseSync(target)
  try {
    createSchema(db)
    insertCanvasProjects(db)
    const workflowInsert = db.prepare(
      'INSERT INTO [creative_workflows] (id, name, category, description, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    for (let index = 1; index <= 3; index += 1) {
      workflowInsert.run(
        `workflow-${index}`,
        `Synthetic workflow ${index}`,
        'synthetic',
        'Synthetic legacy workflow',
        JSON.stringify({ nodes: [], synthetic: index }),
        CREATED,
        UPDATED,
      )
    }
    db.prepare(
      'INSERT INTO [prompts] (id, title, cover_url, prompt, tags, category, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      'prompt-1',
      'Synthetic prompt',
      'https://example.test/cover.png',
      'Synthetic prompt body',
      JSON.stringify(['synthetic']),
      'synthetic',
      CREATED,
      UPDATED,
    )
    db.prepare('INSERT INTO [user_configs] (user_id, asset_data) VALUES (?, ?)').run(
      'synthetic-user',
      JSON.stringify({
        assets: Array.from({ length: 8 }, (_, index) => ({
          id: `asset-${index}`,
          storageKey: `asset:${index < 4 ? 1 : 2}`,
        })),
      }),
    )
  } finally {
    db.close()
  }
}
