import { taskState } from './stop.ts'
import { buildScriptGraph, storyboardMapOf, videoTaskMapOf } from './graph.ts'
import { scriptsTextOfRows } from './parser.ts'
import type {
  ScriptGraph,
  ScriptVideoCopyRecord,
  ScriptVideoRenderRecord,
  ScriptVideoTaskRecord,
  ScriptVideoVersionRecord,
} from './types.ts'

export type PlaybackView = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export function copyView(copy: ScriptVideoCopyRecord) {
  return {
    copyId: copy.id,
    name: copy.name,
    sourceExampleId: copy.sourceExampleId,
    latestVersion: copy.latestVersion,
    createdAt: copy.createdAt,
    updatedAt: copy.updatedAt,
  }
}

function versionSummaryView(version: ScriptVideoVersionRecord) {
  return {
    version: version.version,
    name: version.name,
    snapshotDigest: version.snapshotDigest,
    createdAt: version.createdAt,
  }
}

function taskView(task: ScriptVideoTaskRecord) {
  return {
    taskId: task.id,
    version: task.version,
    kind: task.kind,
    itemKey: task.itemKey,
    status: taskState(task),
    attempt: task.attempt,
    profileKey: task.profileKey,
    requestKey: task.requestKey,
    invocationId: task.invocationId,
    result: task.result,
    errorCode: task.errorCode,
    errorMessage: task.errorMessage,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  }
}

export function renderView(record: ScriptVideoRenderRecord, playback?: PlaybackView) {
  return {
    renderId: record.id,
    copyId: record.copyId,
    version: record.version,
    requestKey: record.requestKey,
    status: record.status,
    attempt: record.attempt,
    title: record.title,
    recipeDigest: record.recipeDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes,
    fileName: record.fileName,
    manifest: record.manifest,
    archiveId: record.archiveId,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(playback === undefined ? {} : { playback }),
  }
}

function graphOfTasks(
  version: ScriptVideoVersionRecord,
  tasks: readonly ScriptVideoTaskRecord[],
): ScriptGraph {
  const storyboardTasks = tasks.filter((task) => task.kind === 'storyboard')
  const videoTasks = tasks.filter((task) => task.kind === 'video')
  return buildScriptGraph({
    rows: version.snapshot.rows,
    settings: version.snapshot.settings,
    storyboards: storyboardMapOf(storyboardTasks),
    videoTasks: videoTaskMapOf(videoTasks.map(taskView)),
  })
}

export function detailView(input: {
  copy: ScriptVideoCopyRecord
  version: ScriptVideoVersionRecord
  versions: readonly ScriptVideoVersionRecord[]
  tasks: readonly ScriptVideoTaskRecord[]
  renders: readonly ReturnType<typeof renderView>[]
}) {
  const graph = graphOfTasks(input.version, input.tasks)
  return {
    copy: copyView(input.copy),
    version: {
      ...versionSummaryView(input.version),
      snapshotDigest: input.version.snapshotDigest,
      sourceExampleId: input.version.sourceExampleId,
      rows: input.version.snapshot.rows,
      settings: input.version.snapshot.settings,
    },
    versions: input.versions.map(versionSummaryView),
    scriptsText: scriptsTextOfRows(input.version.snapshot.rows),
    preview: graph,
    tasks: input.tasks.map(taskView),
    renders: input.renders,
  }
}
