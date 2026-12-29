import {
  CREATED,
  UPDATED,
  syntheticBytes,
  writeBytes,
  writeText,
  writeJson,
  pad,
} from './original-migration-files.mts'

export async function writeJmLibraries(root: string): Promise<void> {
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

const libraryTasks = new Set(['task-a', 'task-b', 'task-1', 'task-2'])
const outputFiles = ['out-1.mp4', 'out-2.mp4', 'out-3.mp4']
function taskSnapshot(entry: TaskDirectory, index: number) {
  const segmentCount = index < 9 ? 2 : 1
  const complete = index < 3
  const snapshot: Record<string, unknown> = {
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
    updated: complete ? UPDATED : CREATED,
    round_number: entry.directory.endsWith('-2') ? 2 : 1,
    round_key: entry.directory.endsWith('-2') ? 'round-2' : 'round-1',
    status: complete ? 'complete' : 'draft',
  }
  if (libraryTasks.has(entry.taskId)) {
    snapshot.library_id = `lib-${(index % 3) + 1}`
  }
  if (complete) snapshot.output = outputFiles[index]!
  if (index >= 3 && index < 6) snapshot.finished_file = outputFiles[index - 3]!
  return snapshot
}

async function writeDrafts(root: string, directories: readonly TaskDirectory[]) {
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
}

export async function writeJmTasks(root: string): Promise<void> {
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
  for (const output of outputFiles) {
    await writeBytes(root, `jm-output/${output}`, syntheticBytes(`jm-output-${output}`))
  }
  for (const [index, entry] of directories.entries()) {
    await writeJson(root, `${entry.directory}/task.json`, taskSnapshot(entry, index))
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
  await writeDrafts(root, directories)
  await writeJson(root, 'jm-tasks/task-a-1/archive.json', {
    status: 'archived',
    output: 'out-3.mp4',
    finished_file: 'out-3.mp4',
    segments: [{}, {}],
  })
  await writeJson(root, 'jm-settings/settings.json', { theme: 'synthetic' })
}
