import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type PreviewConfig = {
  readonly cacheDir: string
  readonly waitMs: number
  readonly leaseTtlSeconds: number
  readonly cacheTtlSeconds: number
  readonly maxBytes: number
}

const PREVIEW_MAX_BYTES = 1024 * 1024 * 1024

function configError(name: string, reason: string): never {
  throw new Error(`配置错误 ${name}: ${reason}`)
}

function envInteger(
  value: string | undefined,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined) return fallback
  const text = value.trim()
  if (!/^\d+$/u.test(text)) configError(name, `须为 ${minimum}-${maximum} 的整数`)
  const parsed = Number(text)
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    configError(name, `须为 ${minimum}-${maximum} 的整数`)
  }
  return parsed
}

export function resolvePreviewConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): PreviewConfig {
  const cacheDir = env.OPTISENSUS_PREVIEW_CACHE_DIR?.trim() || join(tmpdir(), 'optisensus-preview-cache')
  return {
    cacheDir,
    waitMs: envInteger(env.OPTISENSUS_PREVIEW_WAIT_MS, 'OPTISENSUS_PREVIEW_WAIT_MS', 5000, 0, 30000),
    leaseTtlSeconds: envInteger(
      env.OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS,
      'OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS',
      60,
      1,
      3600,
    ),
    cacheTtlSeconds: envInteger(
      env.OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS,
      'OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS',
      2_592_000,
      0,
      31_536_000,
    ),
    maxBytes: PREVIEW_MAX_BYTES,
  }
}
