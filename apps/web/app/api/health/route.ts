import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function appRoot() {
  let current = dirname(fileURLToPath(import.meta.url))
  while (true) {
    if (existsSync(join(current, 'package.json'))) return current
    const parent = dirname(current)
    if (parent === current) return process.cwd()
    current = parent
  }
}

function resolveRelease() {
  const fallback = process.env.OPTISENSUS_RELEASE?.trim() || 'local'
  try {
    const record = JSON.parse(readFileSync(join(appRoot(), '.next/release.json'), 'utf8')) as {
      releaseId?: unknown
    }
    return typeof record.releaseId === 'string' && record.releaseId.trim() ? record.releaseId : fallback
  } catch {
    return fallback
  }
}

const release = resolveRelease()

export function GET(): Response {
  return Response.json(
    { status: 'ok', service: 'optisensus-web', release },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
