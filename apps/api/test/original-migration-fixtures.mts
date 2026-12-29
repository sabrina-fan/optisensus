import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PDFDocument } from 'pdf-lib'
import { buildZip, type ZipEntrySpec } from './support/imports-zip-builder.mts'

type JsonObject = Record<string, unknown>

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const CREATED = '2026-01-01T00:00:00.000Z'
const UPDATED = '2026-01-02T00:00:00.000Z'

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function syntheticBytes(seed: string, kind: 'png' | 'media' = 'media'): Buffer {
  const bytes = Buffer.alloc(96)
  if (kind === 'png') PNG_HEADER.copy(bytes)
  Buffer.from(`synthetic-${seed}`).copy(bytes, kind === 'png' ? PNG_HEADER.length : 0)
  return bytes
}

async function writeBytes(root: string, relative: string, bytes: Buffer): Promise<void> {
  const target = join(root, relative)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, bytes, { mode: 0o600 })
}

async function writeText(root: string, relative: string, value: string): Promise<void> {
  await writeBytes(root, relative, Buffer.from(value, 'utf8'))
}

async function writeJson(root: string, relative: string, value: unknown): Promise<void> {
  await writeText(root, relative, JSON.stringify(value, null, 2))
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}

function icZip(index: number, nodeCount: number, connectionCount: number): Buffer {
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

async function writeIcZips(root: string): Promise<void> {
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

async function writeIcSqlite(root: string): Promise<void> {
  const target = join(root, 'ic/legacy-baseline.db')
  await mkdir(dirname(target), { recursive: true })
  const db = new DatabaseSync(target)
  try {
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

async function syntheticPdf(pageCount: number): Promise<Buffer> {
  const document = await PDFDocument.create()
  for (let page = 0; page < pageCount; page += 1) {
    document.addPage([600, 800])
  }
  return Buffer.from(await document.save())
}

async function writeCyBooks(root: string): Promise<void> {
  const pageCounts = [5, 5, 5, 6, 6]
  const ideaCounts = [2, 1, 1, 1, 1]
  const draftCounts = [0, 1, 1, 0, 0]
  const assetCounts = [1, 0, 0, 1, 0]
  for (let index = 0; index < 5; index += 1) {
    const bookId = `book-${pad(index + 1)}`
    const pageCount = pageCounts[index]!
    const directory = `cy-books/${bookId}.book-studio`
    const pdf = await syntheticPdf(pageCount)
    await writeBytes(root, `${directory}/source.pdf`, pdf)
    await writeBytes(root, `${directory}/1.jpg`, syntheticBytes(`book-${index}-cover`))
    await writeJson(
      root,
      `${directory}/pages.json`,
      Array.from({ length: pageCount }, (_, page) => ({
        page: page + 1,
        text: `Synthetic page ${page + 1}`,
        rotation: 0,
      })),
    )
    await writeJson(root, `${directory}/book.json`, {
      id: bookId,
      title: `Synthetic book ${index + 1}`,
      originalName: 'source.pdf',
      author: 'Synthetic Author',
      pageCount,
      coverPage: 1,
      created: CREATED,
      updated: UPDATED,
      ideas: Array.from({ length: ideaCounts[index]! }, (_, idea) => ({
        id: `idea-${index}-${idea}`,
        title: `Synthetic idea ${idea}`,
        category: 'pages',
        script: 'Synthetic idea script',
        pageRefs: [1],
      })),
      drafts: Array.from({ length: draftCounts[index]! }, (_, draft) => ({
        id: `draft-${index}-${draft}`,
        title: `Synthetic draft ${draft}`,
        category: 'pages',
        script: 'Synthetic draft script',
        pageRefs: [1],
      })),
      assets: Array.from({ length: assetCounts[index]! }, (_, asset) => ({
        id: `asset-${index}-${asset}`,
        name: `Synthetic asset ${asset}`,
      })),
    })
    if (index < 3) continue
    for (let render = 1; render <= 30; render += 1) {
      await writeBytes(
        root,
        `${directory}/renders/render-${pad(render)}.png`,
        syntheticBytes(`book-${index}-render-${render}`, 'png'),
      )
    }
    for (let extra = 1; extra <= 5; extra += 1) {
      await writeBytes(
        root,
        `${directory}/layout-${extra}.png`,
        syntheticBytes(`book-${index}-layout-${extra}`, 'png'),
      )
    }
    await writeText(root, `${directory}/render.log`, 'Synthetic render log\n')
    await writeText(root, `${directory}/BookFilm.tsx`, 'export const SyntheticBookFilm = null\n')
  }
  await writeBytes(
    root,
    'cy-books/incomplete.book-studio/source.pdf',
    Buffer.from('synthetic-incomplete-pdf'),
  )
}

async function writeCyStudio(root: string): Promise<void> {
  const mediaCounts = [6, 6, 6, 5, 5, 5, 5, 5]
  const codeCounts = [7, 7, 7, 7, 7, 7, 6, 6]
  const beatCounts = [2, 2, 1, 1, 1, 1, 1, 1]
  const clipCounts = [1, 1, 1, 1, 0, 0, 0, 0]
  const captionCounts = [2, 2, 2, 2, 2, 2, 2, 1]
  for (let index = 0; index < 8; index += 1) {
    const directory = `cy-studio/studio-${pad(index + 1)}`
    await writeJson(root, `${directory}/project.json`, {
      id: `studio-${index + 1}`,
      module: 'synthetic-remotion',
      beats: Array.from({ length: beatCounts[index]! }, () => ({})),
      clips: Array.from({ length: clipCounts[index]! }, () => ({})),
      captions: Array.from({ length: captionCounts[index]! }, () => ({})),
      assets: Array.from({ length: index === 0 ? 1 : 0 }, () => ({})),
      exports: Array.from({ length: index === 0 ? 1 : 0 }, () => ({})),
    })
    for (let file = 1; file <= mediaCounts[index]!; file += 1) {
      await writeBytes(
        root,
        `${directory}/media/media-${pad(file)}.mp4`,
        syntheticBytes(`studio-${index}-media-${file}`),
      )
    }
    for (let file = 1; file <= codeCounts[index]!; file += 1) {
      await writeText(
        root,
        `${directory}/src/code-${pad(file)}.tsx`,
        `export const synthetic${index}_${file} = null\n`,
      )
    }
    for (let file = 1; file <= 4; file += 1) {
      await writeJson(root, `${directory}/misc/note-${pad(file)}.json`, { synthetic: file })
    }
  }
}

async function writeCyJobs(root: string): Promise<void> {
  const jobCount = 11
  const jobDir = (index: number): string => `cy-jobs/job-${pad((index % jobCount) + 1)}`
  for (let index = 0; index < jobCount; index += 1) {
    await writeJson(root, `${jobDir(index)}/job.json`, {
      id: `job-${index + 1}`,
      status: 'synthetic',
    })
  }
  for (let index = 0; index < 130; index += 1) {
    const extension = index % 3 === 0 ? 'png' : index % 3 === 1 ? 'mp4' : 'wav'
    await writeBytes(
      root,
      `${jobDir(index)}/media/media-${pad(index, 3)}.${extension}`,
      syntheticBytes(`job-media-${index}`),
    )
  }
  for (let index = 0; index < 12; index += 1) {
    await writeBytes(
      root,
      `${jobDir(index)}/finals/final-${pad(index + 1)}.mp4`,
      syntheticBytes(`job-final-${index}`),
    )
    await writeText(
      root,
      `${jobDir(index)}/finals/final-${pad(index + 1)}.srt`,
      `1\n00:00:00,000 --> 00:00:01,000\nSynthetic ${index + 1}\n`,
    )
  }
  for (let index = 0; index < 256; index += 1) {
    await writeText(
      root,
      `${jobDir(index)}/src/code-${pad(index, 3)}.tsx`,
      `export const jobCode${index} = null\n`,
    )
  }
  for (let index = 0; index < 15; index += 1) {
    await writeJson(root, `${jobDir(index)}/transcripts/t-${pad(index + 1)}/transcript.json`, {
      text: `Synthetic transcript ${index + 1}`,
    })
  }
  for (let index = 0; index < 6; index += 1) {
    await writeJson(root, `${jobDir(index)}/audio/sound-${pad(index + 1)}/book-sound.json`, {
      synthetic: true,
    })
    await writeJson(root, `${jobDir(index)}/audio/sources-${pad(index + 1)}/book-sources.json`, {
      synthetic: true,
    })
  }
  for (let index = 0; index < 4; index += 1) {
    await writeJson(root, `${jobDir(index)}/edit/edl-${pad(index + 1)}/edl.json`, { clips: [] })
  }
  for (let index = 0; index < 26; index += 1) {
    await writeJson(root, `${jobDir(index)}/plans/plan-${pad(index + 1)}/plan.json`, { steps: [] })
  }
  for (let index = 0; index < 92; index += 1) {
    await writeJson(root, `${jobDir(index)}/misc/misc-${pad(index + 1, 3)}.json`, {
      synthetic: index + 1,
    })
  }
}

async function writeJmLibraries(root: string): Promise<void> {
  for (let index = 1; index <= 3; index += 1) {
    const directory = `jm-libraries/library-${pad(index)}`
    await writeJson(root, `${directory}/template.json`, {
      id: `lib-${index}`,
      name: `Synthetic library ${index}`,
      created: CREATED,
      assets: { person: '人物参考.mp4', voice: '音色参考.wav' },
    })
    await writeBytes(root, `${directory}/人物参考.mp4`, syntheticBytes(`library-${index}-person`))
    await writeBytes(root, `${directory}/音色参考.wav`, syntheticBytes(`library-${index}-voice`))
  }
}

type TaskDirectory = { directory: string; taskId: string }

async function writeJmTasks(root: string): Promise<void> {
  const directories: TaskDirectory[] = [
    { directory: 'jm-tasks/task-a-1', taskId: 'task-a' },
    { directory: 'jm-tasks/task-a-2', taskId: 'task-a' },
    { directory: 'jm-tasks/task-b-1', taskId: 'task-b' },
    { directory: 'jm-tasks/task-b-2', taskId: 'task-b' },
    ...Array.from({ length: 15 }, (_, index) => ({
      directory: `jm-tasks/task-${pad(index + 1)}`,
      taskId: `task-${index + 1}`,
    })),
  ]
  const libraryTasks = new Set(['task-a', 'task-b', 'task-1', 'task-2'])
  const outputFiles = ['out-1.mp4', 'out-2.mp4', 'out-3.mp4']
  for (const output of outputFiles) {
    await writeBytes(root, `jm-output/${output}`, syntheticBytes(`jm-output-${output}`))
  }
  for (const [index, entry] of directories.entries()) {
    const segmentCount = index < 9 ? 2 : 1
    const complete = index < 3
    const snapshot: JsonObject = {
      id: entry.taskId,
      name: `Synthetic task ${entry.taskId}`,
      production_mode: 'narration',
      script: `Synthetic script ${index}`,
      scene: 'Synthetic scene',
      speed: 1,
      segments: Array.from({ length: segmentCount }, (_, segment) => ({
        id: `segment-${index}-${segment}`,
        text: `Synthetic segment ${segment}`,
      })),
      duration_source: 'auto',
      shooting_mode: 'tripod',
      wardrobe: '',
      created: CREATED,
      updated: index < 3 ? UPDATED : CREATED,
      round_number: entry.directory.endsWith('-2') ? 2 : 1,
      round_key: entry.directory.endsWith('-2') ? 'round-2' : 'round-1',
      status: complete ? 'complete' : 'draft',
    }
    if (libraryTasks.has(entry.taskId)) {
      snapshot.library_id = `lib-${(index % 3) + 1}`
    }
    if (index < 3) snapshot.output = outputFiles[index]!
    if (index >= 3 && index < 6) snapshot.finished_file = outputFiles[index - 3]!
    await writeJson(root, `${entry.directory}/task.json`, snapshot)
    await writeText(root, `${entry.directory}/提取文案.txt`, `Synthetic extracted transcript ${index}\n`)
    await writeJson(root, `${entry.directory}/文案识别校对.json`, {
      text: `Synthetic proofread ${index}`,
    })
    if (index < 12) {
      await writeText(
        root,
        `${entry.directory}/编辑草稿历史.jsonl`,
        `${JSON.stringify({ checkpoint: `history-${index}` })}\n`,
      )
    }
    await writeBytes(
      root,
      `${entry.directory}/media-${pad(index + 1)}.mp4`,
      syntheticBytes(`jm-task-media-${index}`),
    )
  }
  for (let index = 0; index < 21; index += 1) {
    const entry = directories[index % directories.length]!
    await writeBytes(
      root,
      `${entry.directory}/media-extra-${pad(index + 1)}.wav`,
      syntheticBytes(`jm-task-extra-${index}`),
    )
  }
  const duplicateDraft = Buffer.from(
    JSON.stringify({
      checkpoint: 'cp-duplicate',
      round: 'round-1',
      version: 1,
      baseline: '',
      snapshot: { synthetic: true },
      pending: false,
      edited_at: 0,
      saved_at: CREATED,
    }),
  )
  await writeBytes(root, 'jm-tasks/task-a-1/编辑草稿.json', duplicateDraft)
  await writeBytes(root, 'jm-tasks/task-a-2/编辑草稿.json', duplicateDraft)
  for (let index = 2; index < 8; index += 1) {
    const entry = directories[index]!
    await writeJson(root, `${entry.directory}/编辑草稿.json`, {
      checkpoint: `cp-${index}`,
      round: 'round-1',
      version: 1,
      baseline: '',
      snapshot: { synthetic: index },
      pending: false,
      edited_at: 0,
      saved_at: CREATED,
    })
  }
  await writeJson(root, 'jm-tasks/task-a-1/archive.json', {
    status: 'archived',
    output: 'out-3.mp4',
    finished_file: 'out-3.mp4',
    segments: [{}, {}],
  })
  await writeJson(root, 'jm-settings/settings.json', { theme: 'synthetic' })
}

async function writeScriptVideo(root: string): Promise<void> {
  const directory = 'script-video'
  const nodes: JsonObject[] = []
  for (let index = 1; index <= 4; index += 1) {
    nodes.push({
      id: `source-${index}`,
      type: 'text',
      title: `source-${index}`,
      metadata: { content: `Synthetic row ${index}`, seconds: 3 },
    })
  }
  for (let index = 1; index <= 4; index += 1) {
    nodes.push({
      id: `prompt-${index}`,
      type: 'text',
      title: `prompt-${index}`,
      metadata: { content: `Synthetic prompt ${index}` },
    })
  }
  for (let index = 1; index <= 4; index += 1) {
    nodes.push({ id: `video-${index}`, type: 'video', title: `video-${index}`, metadata: {} })
  }
  const connections = Array.from({ length: 8 }, (_, index) => ({
    id: `edge-${index + 1}`,
    fromNodeId: nodes[index % nodes.length]!.id,
    toNodeId: nodes[(index + 5) % nodes.length]!.id,
    referenceOrder: index,
  }))
  await writeJson(root, `${directory}/project.json`, {
    project: {
      id: 'script-video-1',
      title: 'Synthetic script video',
      createdAt: CREATED,
      updatedAt: UPDATED,
      nodes,
      connections,
    },
    files: [{ name: '01.mp4' }, { name: '02.mp4' }, { name: '03.mp4' }, { name: '04.mp4' }],
  })
  for (let index = 1; index <= 4; index += 1) {
    await writeBytes(root, `${directory}/${pad(index)}.mp4`, syntheticBytes(`script-video-${index}`))
  }
  await writeBytes(root, `${directory}/cover.webp`, syntheticBytes('script-video-cover', 'png'))
}

async function writePopost(root: string): Promise<void> {
  const videoZip = (index: number): Buffer =>
    buildZip([
      {
        name: 'video.json',
        data: JSON.stringify({ segments: [{}, {}] }),
      },
      {
        name: 'canvas.json',
        data: JSON.stringify({ scenes: [{}, {}, {}] }),
      },
      { name: `media-${index}-a.mp4`, data: syntheticBytes(`popost-${index}-a`) },
      { name: `media-${index}-b.png`, data: syntheticBytes(`popost-${index}-b`, 'png') },
    ])
  await writeBytes(root, 'popost/archive-01.zip', videoZip(1))
  await writeBytes(root, 'popost/archive-02.zip', videoZip(2))
  const graphicMembers: ZipEntrySpec[] = [
    {
      name: 'social-studio-project.json',
      data: JSON.stringify({ pages: [{}, {}], assets: [], reviews: [] }),
    },
    ...Array.from({ length: 8 }, (_, index) => ({
      name: `graphic-${index + 1}.txt`,
      data: `Synthetic graphic ${index + 1}`,
    })),
  ]
  await writeBytes(root, 'popost/archive-03.zip', buildZip(graphicMembers))
  for (let index = 1; index <= 5; index += 1) {
    await writeBytes(
      root,
      `popost-media/popost-${pad(index)}.png`,
      syntheticBytes(`popost-media-${index}`, 'png'),
    )
  }
}

function remakeReview(keyCount: number, flaggedCount: number, noteCount: number): JsonObject {
  const value: JsonObject = {
    flagged: Array.from({ length: flaggedCount }, () => ({})),
    notes: Array.from({ length: noteCount }, () => 'Synthetic note'),
  }
  for (let index = Object.keys(value).length; index < keyCount; index += 1) {
    value[`field${index}`] = index
  }
  return value
}

async function writeRemake(root: string): Promise<void> {
  const mediaCounts = [5, 5, 4, 4]
  const segmentCounts = [2, 2, 3, 3]
  const shotCounts = [2, 2, 3, 3]
  const reviewCounts = [10, 10, 11, 12]
  const flaggedCounts = [1, 0, 1, 0]
  for (let index = 0; index < 4; index += 1) {
    const media = Array.from({ length: mediaCounts[index]! }, (_, mediaIndex) => ({
      name: `media-${index + 1}-${mediaIndex + 1}.mp4`,
      data: syntheticBytes(`remake-${index}-${mediaIndex}`),
    }))
    const otherCount = 8 - media.length
    const entries: ZipEntrySpec[] = [
      {
        name: 'video.json',
        data: JSON.stringify({ segments: Array.from({ length: segmentCounts[index]! }, () => ({})) }),
      },
      {
        name: 'remake-map.json',
        data: JSON.stringify({ shots: Array.from({ length: shotCounts[index]! }, () => ({})) }),
      },
      {
        name: 'remake-review.json',
        data: JSON.stringify(
          remakeReview(reviewCounts[index]!, flaggedCounts[index]!, index % 2 === 0 ? 1 : 2),
        ),
      },
      ...media,
      ...Array.from({ length: otherCount }, (_, otherIndex) => ({
        name: `other-${index + 1}-${otherIndex + 1}.txt`,
        data: `Synthetic other ${otherIndex + 1}`,
      })),
    ]
    await writeBytes(root, `remake/archive-${pad(index + 1)}.zip`, buildZip(entries))
  }
  for (let index = 1; index <= 7; index += 1) {
    await writeBytes(root, `remake-media/remake-${pad(index)}.mp4`, syntheticBytes(`remake-media-${index}`))
  }
}

export async function createOriginalMigrationFixture(root: string): Promise<string> {
  await mkdir(root, { recursive: true, mode: 0o700 })
  await writeIcZips(root)
  await writeIcSqlite(root)
  await writeCyBooks(root)
  await writeCyStudio(root)
  await writeCyJobs(root)
  await writeJmLibraries(root)
  await writeJmTasks(root)
  await writeScriptVideo(root)
  await writePopost(root)
  await writeRemake(root)
  return root
}
