import { readFileSync } from 'node:fs'

function resolveRelease(): string {
  try {
    const value: unknown = JSON.parse(readFileSync(new URL('./release.json', import.meta.url), 'utf8'))
    if (
      typeof value === 'object' &&
      value !== null &&
      'releaseId' in value &&
      typeof value.releaseId === 'string' &&
      value.releaseId.trim().length > 0
    ) {
      return value.releaseId
    }
  } catch {
    // 未打包或仅做源码检查时回退到环境标识。
  }
  const configured = process.env.OPTISENSUS_RELEASE?.trim()
  return configured && configured.length > 0 ? configured : 'local'
}

const release = resolveRelease()

export function readRelease(): string {
  return release
}
