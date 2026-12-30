import {
  allDefined,
  bool,
  intAtLeast,
  isRec,
  nullableStr,
  num,
  parseArray,
  parseGraph,
  parseRow,
  parseSettings,
  parseWorkflow,
  str,
} from './script-video-parse-base.ts'
import type {
  ScriptCopyDetail,
  ScriptCopySummary,
  ScriptModelProfile,
  ScriptRenderPlayback,
  ScriptRenderStatus,
  ScriptRenderView,
  ScriptTaskKind,
  ScriptTaskResult,
  ScriptTaskStatus,
  ScriptTaskView,
  ScriptVersionDetail,
  ScriptVersionSummary,
} from './script-video-types.ts'

function parseVersionSummary(value: unknown): ScriptVersionSummary | undefined {
  if (!isRec(value)) return undefined
  const version = intAtLeast(value.version, 1)
  const name = str(value.name)
  const snapshotDigest = str(value.snapshotDigest)
  const createdAt = str(value.createdAt)
  if (
    version === undefined ||
    name === undefined ||
    snapshotDigest === undefined ||
    createdAt === undefined
  ) {
    return undefined
  }
  return { version, name, snapshotDigest, createdAt }
}

function parseVersionDetail(value: unknown): ScriptVersionDetail | undefined {
  const summary = parseVersionSummary(value)
  if (!summary || !isRec(value)) return undefined
  const sourceExampleId = nullableStr(value.sourceExampleId)
  const rows = parseArray(value.rows, parseRow)
  const settings = parseSettings(value.settings)
  if (sourceExampleId === undefined || rows === undefined || settings === undefined) return undefined
  return { ...summary, sourceExampleId, rows, settings }
}

function parseCopySummary(value: unknown): ScriptCopySummary | undefined {
  if (!isRec(value)) return undefined
  const copyId = str(value.copyId)
  const name = str(value.name)
  const sourceExampleId = nullableStr(value.sourceExampleId)
  const latestVersion = intAtLeast(value.latestVersion, 1)
  const createdAt = str(value.createdAt)
  const updatedAt = str(value.updatedAt)
  if (
    copyId === undefined ||
    name === undefined ||
    sourceExampleId === undefined ||
    latestVersion === undefined ||
    createdAt === undefined ||
    updatedAt === undefined
  ) {
    return undefined
  }
  return { copyId, name, sourceExampleId, latestVersion, createdAt, updatedAt }
}

function taskKindOf(value: unknown): ScriptTaskKind | undefined {
  return value === 'storyboard' || value === 'video' ? value : undefined
}

function taskStatusOf(value: unknown): ScriptTaskStatus | undefined {
  if (value === 'stopped' || value === 'stop_requested' || value === 'cancelled') return value
  return value === 'pending' || value === 'succeeded' || value === 'failed' ? value : undefined
}

function renderStatusOf(value: unknown): ScriptRenderStatus | undefined {
  return value === 'pending' || value === 'succeeded' || value === 'failed' ? value : undefined
}

const STRING_RESULT_KEYS = [
  'batchKey',
  'videoPurpose',
  'promptText',
  'invocationId',
  'modelId',
  'provider',
  'assetId',
  'assetVersionId',
  'assetName',
  'fileName',
  'digest',
  'mediaType',
] as const

const NUMBER_RESULT_KEYS = ['configVersion', 'byteSize', 'width', 'height', 'durationMs'] as const

function parseTaskResult(value: unknown): ScriptTaskResult | undefined {
  if (!isRec(value)) return undefined
  const result: ScriptTaskResult = {}
  for (const key of STRING_RESULT_KEYS) {
    const entry = str(value[key])
    if (entry !== undefined) Object.assign(result, { [key]: entry })
  }
  for (const key of NUMBER_RESULT_KEYS) {
    const entry = num(value[key])
    if (entry !== undefined) Object.assign(result, { [key]: entry })
  }
  return result
}

function parseTaskView(value: unknown): ScriptTaskView | undefined {
  if (!isRec(value)) return undefined
  const task = {
    taskId: str(value.taskId),
    version: intAtLeast(value.version, 1),
    kind: taskKindOf(value.kind),
    itemKey: str(value.itemKey),
    status: taskStatusOf(value.status),
    attempt: intAtLeast(value.attempt, 1),
    profileKey: str(value.profileKey),
    invocationId: nullableStr(value.invocationId),
    result: parseTaskResult(value.result),
    errorCode: nullableStr(value.errorCode),
    errorMessage: nullableStr(value.errorMessage),
    updatedAt: str(value.updatedAt),
  }
  if (!allDefined(task)) return undefined
  return task
}

function parsePlayback(value: unknown): ScriptRenderPlayback | undefined | null {
  if (value === undefined) return null
  if (!isRec(value)) return undefined
  const playback = {
    url: str(value.url),
    method: str(value.method),
    purpose: str(value.purpose),
    versionId: str(value.versionId),
    expiresAt: str(value.expiresAt),
  }
  if (!allDefined(playback)) return undefined
  return playback
}

function parseRenderView(value: unknown): ScriptRenderView | undefined {
  if (!isRec(value)) return undefined
  const manifest = isRec(value.manifest) ? value.manifest : undefined
  const render = {
    renderId: str(value.renderId),
    copyId: str(value.copyId),
    version: intAtLeast(value.version, 1),
    requestKey: str(value.requestKey),
    status: renderStatusOf(value.status),
    attempt: intAtLeast(value.attempt, 1),
    title: str(value.title),
    recipeDigest: str(value.recipeDigest),
    outputVersionId: nullableStr(value.outputVersionId),
    outputSha256: nullableStr(value.outputSha256),
    outputBytes: value.outputBytes === null ? null : num(value.outputBytes),
    fileName: nullableStr(value.fileName),
    manifest,
    archiveId: nullableStr(value.archiveId),
    errorCode: nullableStr(value.errorCode),
    errorMessage: nullableStr(value.errorMessage),
    updatedAt: str(value.updatedAt),
    playback: parsePlayback(value.playback),
  }
  if (!allDefined(render)) return undefined
  const { playback, ...rest } = render
  return { ...rest, ...(playback === null ? {} : { playback }) }
}

function parseCopyDetail(payload: unknown): ScriptCopyDetail | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  const copy = parseCopySummary(payload.copy)
  const version = parseVersionDetail(payload.version)
  const versions = parseArray(payload.versions, parseVersionSummary)
  const scriptsText = str(payload.scriptsText)
  const preview = parseGraph(payload.preview)
  const tasks = parseArray(payload.tasks, parseTaskView)
  const renders = parseArray(payload.renders, parseRenderView)
  if (
    copy === undefined ||
    version === undefined ||
    versions === undefined ||
    scriptsText === undefined ||
    preview === undefined ||
    tasks === undefined ||
    renders === undefined
  ) {
    return undefined
  }
  return { copy, version, versions, scriptsText, preview, tasks, renders }
}

export function parseCopiesEnvelope(payload: unknown): ScriptCopySummary[] | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  return parseArray(payload.copies, parseCopySummary)
}

export function parseCopyEnvelope(payload: unknown): ScriptCopyDetail | undefined {
  return parseCopyDetail(payload)
}

export function parseProfilesEnvelope(payload: unknown, purpose: string): ScriptModelProfile[] | undefined {
  if (!isRec(payload) || payload.status !== 'ok' || !Array.isArray(payload.profiles)) return undefined
  const profiles: ScriptModelProfile[] = []
  for (const value of payload.profiles) {
    if (!isRec(value) || value.purpose !== purpose) continue
    const profile = parseProfile(value, purpose)
    if (profile) profiles.push(profile)
  }
  return profiles
}

function authorizedVideo(value: Record<string, unknown>) {
  if (value.available !== true || value.unavailableReason !== null) return false
  const auth = value.authorization
  if (!isRec(auth) || auth.authorized !== true || auth.state !== 'active') return false
  return auth.expiresAt === null || Date.parse(str(auth.expiresAt) ?? '') > Date.now()
}

function generationFields(value: Record<string, unknown>, purpose: string) {
  if (purpose === 'script.storyboard') return { resolutions: [] }
  if (!authorizedVideo(value)) return
  // 新目录以 kinds 为准，旧目录没有 generation 时才看显式视频能力。
  if (value.generation === undefined) {
    if (Array.isArray(value.capabilities) && value.capabilities.includes('generation.video'))
      return { resolutions: [] }
    return
  }
  return publishedGeneration(value.generation, value.workflowOptions, purpose)
}

function publishedGeneration(generation: unknown, options: unknown, purpose: string) {
  if (!isRec(generation)) return
  const kinds = parseArray(generation.kinds, str)
  const resolutions = parseArray(generation.resolutions, str)
  if (!kinds || !resolutions) return
  const workflowOptions =
    purpose === 'media.generate' && kinds.includes('workflow')
      ? (parseArray(options, parseWorkflow) ?? [])
      : []
  const workflowOnly = !kinds.includes('video')
  if (workflowOnly && !workflowOptions.length) return
  return { resolutions, workflowOnly, workflowOptions }
}

function parseProfile(value: Record<string, unknown>, purpose: string): ScriptModelProfile | undefined {
  const fields = {
    profileKey: str(value.profileKey),
    displayName: str(value.displayName),
    provider: str(value.provider),
    configVersion: intAtLeast(value.configVersion, 1),
    modelId: str(value.modelId),
    available: bool(value.available),
    unavailableReason: nullableStr(value.unavailableReason),
  }
  if (!allDefined(fields) || !fields.profileKey) return
  const generation = generationFields(value, purpose)
  return generation && { ...fields, purpose, ...generation }
}

export function parseRendersEnvelope(payload: unknown): ScriptRenderView[] | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  return parseArray(payload.renders, parseRenderView)
}

export function parseRenderEnvelope(payload: unknown): ScriptRenderView | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  return parseRenderView(payload.render)
}
