import { parseVideoQuote, confirmVideo } from './video-price.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import { parseArchiveEnvelope, parseGrantEnvelope } from './script-video-archive-parsers.ts'
import {
  parseCopiesEnvelope,
  parseCopyEnvelope,
  parseProfilesEnvelope,
  parseRenderEnvelope,
  parseRendersEnvelope,
} from './script-video-parsers.ts'
import {
  parseExampleEnvelope,
  parseExamplesEnvelope,
  parsePreviewEnvelope,
} from './script-video-parse-base.ts'
import type {
  ScriptTaskView,
  ScriptArchive,
  ScriptCopyDetail,
  ScriptCopySummary,
  ScriptDownloadGrant,
  ScriptExampleDetail,
  ScriptExampleSummary,
  ScriptModelProfile,
  ScriptPreview,
  ScriptRenderView,
  ScriptRowSetting,
  ScriptSettings,
} from './script-video-types.ts'

export class ScriptVideoApiError extends Error {
  override readonly name = 'ScriptVideoApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function scriptVideoBasePath(workspaceId: string, projectId: string): string {
  return (
    `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}` +
    `/workbenches/ic/projects/${encodeURIComponent(projectId)}/script-videos`
  )
}

export type ScriptPreviewInput = {
  scriptsText: string
  rowSettings?: ScriptRowSetting[]
  settings?: ScriptSettings
}

export type ScriptCreateInput = {
  requestKey: string
  name: string
  sourceExampleId?: string
  scriptsText?: string
  rowSettings?: ScriptRowSetting[]
  settings?: ScriptSettings
}

export type ScriptPatchInput = {
  expectedVersion: number
  requestKey?: string
  name?: string
  scriptsText?: string
  rowSettings?: ScriptRowSetting[]
  settings?: ScriptSettings
}

export type ScriptRetryInput = {
  requestKey?: string
  version?: number
  kind?: 'storyboard' | 'video'
  itemKey?: string
  storyboardProfileKey?: string
  videoProfileKey?: string
}

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' }

function jsonInit(method: 'POST' | 'PATCH', body: unknown): RequestInit {
  return { body: JSON.stringify(body), method, headers: JSON_HEADERS }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const options = Object.assign({ cache: 'no-store', credentials: 'same-origin' }, init)
  const response = await fetch(path, options)
  const payload = await readJsonRecord(response)
  if (response.ok) {
    if (payload) return payload
    throw new ScriptVideoApiError('SCRIPT_VIDEO_RESPONSE_INVALID', fallback, response.status)
  }
  const code = typeof payload?.code === 'string' ? payload.code : 'SCRIPT_VIDEO_REQUEST_FAILED'
  throw new ScriptVideoApiError(code, safeErrorMessage(payload, fallback), response.status)
}

async function parseOrThrow<T>(
  load: Promise<JsonRecord>,
  parse: (payload: unknown) => T | undefined,
  fallback: string,
): Promise<T> {
  const parsed = parse(await load)
  if (parsed !== undefined) return parsed
  throw new ScriptVideoApiError('SCRIPT_VIDEO_RESPONSE_INVALID', fallback, 200)
}

export function fetchScriptExamples(base: string): Promise<ScriptExampleSummary[]> {
  return parseOrThrow(
    requestObject(`${base}/examples`, undefined, '示例加载失败'),
    parseExamplesEnvelope,
    '示例响应异常',
  )
}

export function fetchScriptExample(base: string, exampleId: string): Promise<ScriptExampleDetail> {
  return parseOrThrow(
    requestObject(`${base}/examples/${encodeURIComponent(exampleId)}`, undefined, '示例详情加载失败'),
    parseExampleEnvelope,
    '示例详情响应异常',
  )
}

export function previewScript(base: string, input: ScriptPreviewInput): Promise<ScriptPreview> {
  return parseOrThrow(
    requestObject(`${base}/preview`, jsonInit('POST', input), '脚本预览失败'),
    parsePreviewEnvelope,
    '脚本预览响应异常',
  )
}

export function fetchScriptProfiles(base: string, purpose: string): Promise<ScriptModelProfile[]> {
  const query = new URLSearchParams({ purpose })
  return parseOrThrow(
    requestObject(`${base}/model-profiles?${query.toString()}`, undefined, '模型配置加载失败'),
    (payload) => parseProfilesEnvelope(payload, purpose),
    '模型配置响应异常',
  )
}

export function fetchScriptCopies(base: string): Promise<ScriptCopySummary[]> {
  return parseOrThrow(
    requestObject(base, undefined, '脚本副本加载失败'),
    parseCopiesEnvelope,
    '脚本副本响应异常',
  )
}

export function createScriptCopy(base: string, input: ScriptCreateInput): Promise<ScriptCopyDetail> {
  return parseOrThrow(
    requestObject(base, jsonInit('POST', input), '另存个人副本失败'),
    parseCopyEnvelope,
    '脚本副本响应异常',
  )
}

export function fetchScriptCopy(base: string, copyId: string): Promise<ScriptCopyDetail> {
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(copyId)}`, undefined, '脚本副本加载失败'),
    parseCopyEnvelope,
    '脚本副本响应异常',
  )
}

export function updateScriptCopy(
  base: string,
  copyId: string,
  input: ScriptPatchInput,
): Promise<ScriptCopyDetail> {
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(copyId)}`, jsonInit('PATCH', input), '脚本副本保存失败'),
    parseCopyEnvelope,
    '脚本副本响应异常',
  )
}

export function stopScriptTasks(
  base: string,
  copyId: string,
  input: { version: number; requestKey: string },
) {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/tasks/stop`,
      jsonInit('POST', input),
      '停止请求未送达',
    ),
    parseCopyEnvelope,
    '脚本副本响应异常',
  )
}

export async function confirmScriptVideo(
  base: string,
  copyId: string,
  task: ScriptTaskView,
  profiles: ScriptModelProfile[],
) {
  const url = base + '/' + encodeURIComponent(copyId) + '/tasks/retry'
  const request = { version: task.version, taskId: task.taskId }
  const preview = await requestObject(
    url,
    jsonInit('POST', { ...request, videoAction: 'quote' }),
    '视频核价失败',
  )
  if (!preview.quote) return parseOrThrow(Promise.resolve(preview), parseCopyEnvelope, '脚本副本响应异常')
  // 先让服务端按原键恢复。只有新报价才需要当前可用的档案，旧任务默认 media.generate。
  const purpose = task.result.videoPurpose ?? 'media.generate'
  const profile = profiles.find((p) => p.profileKey === task.profileKey && p.purpose === purpose)
  if (!profile || profile.workflowOnly) throw new Error('原视频配置不可用或重名，请刷新后核对。未提交生成。')
  const current = (await fetchScriptProfiles(base, purpose)).filter((p) => p.profileKey === task.profileKey)
  if (
    current.length !== 1 ||
    current[0]?.configVersion !== profile.configVersion ||
    current[0].modelId !== profile.modelId
  )
    throw new Error('视频配置已更新，请刷新页面后重新核价。未提交生成。')
  const confirmation = await confirmVideo(
    parseVideoQuote(preview.quote),
    profile.displayName + ' · ' + profile.modelId,
    '第 ' + task.itemKey + ' 段',
  )
  return parseOrThrow(
    requestObject(
      url,
      jsonInit('POST', { ...request, videoAction: 'confirm', confirmation }),
      '视频提交失败',
    ),
    parseCopyEnvelope,
    '脚本副本响应异常',
  )
}

export function retryScriptTasks(
  base: string,
  copyId: string,
  input: ScriptRetryInput,
): Promise<ScriptCopyDetail> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/tasks/retry`,
      jsonInit('POST', input),
      '失败任务重试失败',
    ),
    parseCopyEnvelope,
    '脚本副本响应异常',
  )
}

export function fetchScriptRenders(base: string, copyId: string): Promise<ScriptRenderView[]> {
  return parseOrThrow(
    requestObject(`${base}/${encodeURIComponent(copyId)}/renders`, undefined, '渲染记录加载失败'),
    parseRendersEnvelope,
    '渲染记录响应异常',
  )
}

export function createScriptRender(
  base: string,
  copyId: string,
  requestKey: string,
): Promise<ScriptRenderView> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/renders`,
      jsonInit('POST', { requestKey }),
      '隔离渲染失败',
    ),
    parseRenderEnvelope,
    '渲染响应异常',
  )
}

export function retryScriptRender(base: string, copyId: string, renderId: string): Promise<ScriptRenderView> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/renders/${encodeURIComponent(renderId)}/retry`,
      jsonInit('POST', {}),
      '隔离渲染重试失败',
    ),
    parseRenderEnvelope,
    '渲染响应异常',
  )
}

export function createScriptArchive(base: string, copyId: string, renderId: string): Promise<ScriptArchive> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/renders/${encodeURIComponent(renderId)}/archive`,
      jsonInit('POST', {}),
      '作品归档失败',
    ),
    parseArchiveEnvelope,
    '归档响应异常',
  )
}

export function fetchScriptArchive(base: string, copyId: string, renderId: string): Promise<ScriptArchive> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/renders/${encodeURIComponent(renderId)}/archive`,
      undefined,
      '归档加载失败',
    ),
    parseArchiveEnvelope,
    '归档响应异常',
  )
}

export function retryScriptArchive(base: string, copyId: string, renderId: string): Promise<ScriptArchive> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/renders/${encodeURIComponent(renderId)}/archive/retry`,
      jsonInit('POST', {}),
      '归档重试失败',
    ),
    parseArchiveEnvelope,
    '归档响应异常',
  )
}

export function grantScriptDownload(
  base: string,
  copyId: string,
  renderId: string,
): Promise<ScriptDownloadGrant> {
  return parseOrThrow(
    requestObject(
      `${base}/${encodeURIComponent(copyId)}/renders/${encodeURIComponent(renderId)}/archive/download-grants`,
      jsonInit('POST', {}),
      '下载授权申请失败',
    ),
    parseGrantEnvelope,
    '下载授权响应异常',
  )
}

export function scriptVideoErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof ScriptVideoApiError) return `${cause.message}（${cause.code}）`
  if (cause instanceof Error && cause.message.length > 0) return cause.message
  return fallback
}
