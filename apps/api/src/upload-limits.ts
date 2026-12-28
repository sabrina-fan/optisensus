const KIB = 1024
const MIB = 1024 * 1024
const GIB = 1024 * 1024 * 1024

export type ApiUploadLimits = {
  readonly json: number
  readonly canvasDocumentJson: number
  readonly draftJson: number
  readonly libraryBytes: number
  readonly pdfBytes: number
  readonly audioBytes: number
  readonly binaryBytes: number
  readonly archiveBytes: number
  readonly archiveBase64Chars: number
  readonly partResponseBytes: number
  readonly rawBodyConcurrency: number
  readonly rawBodyInFlightBytes: number
}

const ENV_NAMES = {
  json: 'OPTISENSUS_API_JSON_BODY_BYTES',
  libraryBytes: 'OPTISENSUS_API_LIBRARY_BODY_BYTES',
  pdfBytes: 'OPTISENSUS_API_PDF_BODY_BYTES',
  audioBytes: 'OPTISENSUS_API_AUDIO_BODY_BYTES',
  binaryBytes: 'OPTISENSUS_API_BINARY_BODY_BYTES',
  archiveBytes: 'OPTISENSUS_API_ARCHIVE_BODY_BYTES',
  partResponseBytes: 'OPTISENSUS_API_UPLOAD_PART_RESPONSE_BYTES',
  rawBodyConcurrency: 'OPTISENSUS_API_RAW_BODY_CONCURRENCY',
  rawBodyInFlightBytes: 'OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES',
} as const

const DEFAULTS = {
  json: MIB,
  libraryBytes: 300_000_000,
  pdfBytes: 150_000_000,
  audioBytes: 100_000_000,
  binaryBytes: 300_000_000,
  archiveBytes: 64 * MIB,
  partResponseBytes: 64 * KIB,
  rawBodyConcurrency: 4,
  rawBodyInFlightBytes: 512 * MIB,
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

export function resolveApiUploadLimits(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ApiUploadLimits {
  const values = {} as Record<keyof typeof DEFAULTS, number>
  for (const key of Object.keys(DEFAULTS) as (keyof typeof DEFAULTS)[]) {
    const envName = ENV_NAMES[key]
    values[key] = integer(env[envName], envName, DEFAULTS[key])
  }
  return {
    ...values,
    // 画布回读默认 4 MiB，给响应信封保留 32 KiB。显式 JSON 限额仍优先。
    canvasDocumentJson: env[ENV_NAMES.json] === undefined ? 4 * MIB - 32 * KIB : values.json,
    // 草稿限额只计算 snapshot。为任务、检查点和基线预留 JSON 空间，显式传输上限优先。
    draftJson: env[ENV_NAMES.json] === undefined ? MIB + 16 * KIB : values.json,
    archiveBase64Chars: Math.ceil(values.archiveBytes / 3) * 4,
  }
}
