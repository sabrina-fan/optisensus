import { expandedLimit, type ResponseLimit } from './narration-response-limit.ts'
const KIB = 1024
const MIB = 1024 * 1024
const GIB = 1024 * 1024 * 1024

export const WEB_UPLOAD_DEFAULTS = {
  authRequestBytes: 64 * KIB,
  workbenchRequestBytes: 1 * MIB,
  authResponseBytes: 64 * KIB,
  workbenchResponseBytes: 256 * KIB,
  // 快照最多 1 MiB，另计草稿信封。
  draftRequestBytes: MIB + 16 * KIB,
  draftResponseBytes: MIB + 16 * KIB,
  // 任务包含分段、长稿、时间证据，预算接口还会逐段返回账务明细。
  narrationTaskResponseBytes: 8 * MIB,
  narrationPromptsResponseBytes: 2 * MIB,
  bookStudioRequestBytes: 150_000_000,
  bookStudioResponseBytes: 2 * MIB,
  libraryUploadBytes: 300_000_000,
  libraryJsonBytes: 4 * MIB,
  frameJobsJsonBytes: 1 * MIB,
  frameJobsPartBytes: 64 * MIB,
  canvasRequestBytes: 92 * MIB,
  canvasJsonResponseBytes: 4 * MIB,
  canvasArchiveResponseBytes: 64 * MIB + 64 * KIB,
  depthVideoBytes: 64 * MIB + 64 * KIB,
  depthJsonBytes: 64 * KIB,
  downloadBytes: 256 * MIB + 64 * KIB,
  errorBytes: 256 * KIB,
  partResponseBytes: 64 * KIB,
} as const

export type WebUploadLimits = {
  readonly authRequestBytes: number
  readonly workbenchRequestBytes: number
  readonly authResponseBytes: number
  readonly workbenchResponseBytes: number
  readonly draftRequestBytes: number
  readonly draftResponseBytes: number
  readonly narrationTaskResponseBytes: number
  readonly narrationPromptsResponseBytes: number
  readonly bookStudioRequestBytes: number
  readonly bookStudioResponseBytes: number
  readonly libraryUploadBytes: number
  readonly libraryJsonBytes: number
  readonly frameJobsJsonBytes: number
  readonly frameJobsPartBytes: number
  readonly canvasRequestBytes: number
  readonly canvasJsonResponseBytes: number
  readonly canvasArchiveResponseBytes: number
  readonly depthVideoBytes: number
  readonly depthJsonBytes: number
  readonly downloadBytes: number
  readonly errorBytes: number
  readonly partResponseBytes: number
}

const ENV_NAMES = {
  authRequestBytes: 'OPTISENSUS_WEB_AUTH_REQUEST_BYTES',
  workbenchRequestBytes: 'OPTISENSUS_WEB_WORKBENCH_REQUEST_BYTES',
  authResponseBytes: 'OPTISENSUS_WEB_AUTH_RESPONSE_BYTES',
  workbenchResponseBytes: 'OPTISENSUS_WEB_WORKBENCH_RESPONSE_BYTES',
  draftRequestBytes: 'OPTISENSUS_WEB_WORKBENCH_REQUEST_BYTES',
  draftResponseBytes: 'OPTISENSUS_WEB_WORKBENCH_RESPONSE_BYTES',
  narrationTaskResponseBytes: 'OPTISENSUS_WEB_WORKBENCH_RESPONSE_BYTES',
  narrationPromptsResponseBytes: 'OPTISENSUS_WEB_NARRATION_PROMPTS_RESPONSE_BYTES',
  bookStudioRequestBytes: 'OPTISENSUS_WEB_BOOK_STUDIO_REQUEST_BYTES',
  bookStudioResponseBytes: 'OPTISENSUS_WEB_BOOK_STUDIO_RESPONSE_BYTES',
  libraryUploadBytes: 'OPTISENSUS_WEB_LIBRARY_UPLOAD_BYTES',
  libraryJsonBytes: 'OPTISENSUS_WEB_LIBRARY_JSON_BYTES',
  frameJobsJsonBytes: 'OPTISENSUS_WEB_FRAME_JOBS_JSON_BYTES',
  frameJobsPartBytes: 'OPTISENSUS_WEB_FRAME_JOBS_PART_BYTES',
  canvasRequestBytes: 'OPTISENSUS_WEB_CANVAS_REQUEST_BYTES',
  canvasJsonResponseBytes: 'OPTISENSUS_WEB_CANVAS_JSON_RESPONSE_BYTES',
  canvasArchiveResponseBytes: 'OPTISENSUS_WEB_CANVAS_ARCHIVE_RESPONSE_BYTES',
  depthVideoBytes: 'OPTISENSUS_WEB_DEPTH_VIDEO_BYTES',
  depthJsonBytes: 'OPTISENSUS_WEB_DEPTH_JSON_BYTES',
  downloadBytes: 'OPTISENSUS_WEB_DOWNLOAD_BYTES',
  errorBytes: 'OPTISENSUS_WEB_ERROR_BYTES',
  partResponseBytes: 'OPTISENSUS_WEB_PART_RESPONSE_BYTES',
} as const

function integer(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback
  if (!/^\d+$/u.test(value)) throw new Error(`配置错误 ${name}: 须为 1-${GIB} 的整数`)
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > GIB) {
    throw new Error(`配置错误 ${name}: 须为 1-${GIB} 的整数`)
  }
  return parsed
}

export function resolveWebUploadLimits(
  env: Readonly<Record<string, string | undefined>> = process.env,
): WebUploadLimits {
  const result = {} as Record<keyof WebUploadLimits, number>
  for (const key of Object.keys(WEB_UPLOAD_DEFAULTS) as (keyof WebUploadLimits)[]) {
    const envName = ENV_NAMES[key]
    result[key] = integer(env[envName], envName, WEB_UPLOAD_DEFAULTS[key])
  }
  return result as WebUploadLimits
}

function taskRoute(pathname: string) {
  const route =
    /^\/api\/workbench\/workspaces\/[\w-]+\/workbenches\/jm\/projects\/[\w-]+\/jm\/tasks(?:\/([\w-]+)(?:\/(.+))?)?$/u.exec(
      pathname,
    )
  return route?.[1] === 'trash' ? null : route
}

export function returnsNarrationPrompts(pathname: string, method: string) {
  return (method === 'GET' || method === 'PUT') && taskRoute(pathname)?.[2] === 'prompts'
}

export function returnsNarrationTask(pathname: string, method: string): boolean {
  const route = taskRoute(pathname)
  if (!route) return false
  if (!route[1]) return method === 'POST'
  const action = route[2] ?? ''
  if (method === 'GET') return ['', 'budget'].includes(action)
  if (method === 'PUT') return ['', 'budget', 'segments'].includes(action)
  return (
    method === 'POST' &&
    (/^(?:restore|restart|apply-library|save-as-template|copy-appearance|plan|calibrate|generate)$/u.test(
      action,
    ) ||
      /^budget\/(?:reserve|requests\/[\w-]+\/(?:release|mark-review|settle|reverse))$/u.test(action))
  )
}

export function narrationTaskLimit(limits: WebUploadLimits, prompts = false): ResponseLimit {
  if (prompts && process.env[ENV_NAMES.narrationPromptsResponseBytes] !== undefined)
    return limits.narrationPromptsResponseBytes
  if (process.env[ENV_NAMES.narrationTaskResponseBytes] !== undefined)
    return limits.narrationTaskResponseBytes
  return expandedLimit(limits.narrationTaskResponseBytes, prompts)
}
