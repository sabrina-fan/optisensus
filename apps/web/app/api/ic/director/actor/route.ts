import { asRecord } from '../../../../../lib/canvas-archive-wire.ts'
import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../lib/api-base.ts'
import { loadWorkspaceList } from '../../../../../lib/workbench-access.ts'
import { sameOriginRequest } from '../../../../../lib/identity-proxy.ts'
import { UE_ACTOR } from '../../../../ic-005/director-lab/fixtures.ts'

export const runtime = 'nodejs'
const headers = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Type': 'application/octet-stream',
}
const reject = (status: number) => new Response(null, { status, headers })

async function permitted(cookie: string, workspace: string, canvas: string) {
  const base = resolveBusinessApiBase()
  if (!base) throw new Error()
  const list = await loadWorkspaceList(base, cookie)
  if (list.kind === 'unavailable') throw new Error()
  if (list.kind !== 'data') return false
  const space = list.data.find((w) => w.id === workspace)
  if (!space?.workbenches.some((entry) => entry.workbench === 'ic' && entry.canWrite)) return false
  return activeCanvas(base, cookie, workspace, canvas)
}
async function activeCanvas(base: string, cookie: string, workspace: string, canvas: string) {
  const result = await fetch(
    base + '/v1/workbench/workspaces/' + workspace + '/workbenches/ic/canvases/' + canvas,
    {
      headers: { cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    },
  )
  if (result.status >= 500) throw new Error()
  if (!result.ok) return false
  const data = asRecord(await result.json())
  const project = asRecord(data?.canvas)
  return project?.id === canvas && project.status === 'active'
}

async function licensedModel() {
  const path = process.env.OPTISENSUS_DIRECTOR_UE_GLB
  if (!path || !isAbsolute(path)) return reject(503)
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size !== UE_ACTOR.bytes) return reject(422)
    const data = new Uint8Array(UE_ACTOR.bytes)
    const result = await file.read(data, 0, data.length, 0)
    if (
      result.bytesRead !== data.length ||
      createHash('sha256').update(data).digest('hex') !== UE_ACTOR.sha256
    )
      return reject(422)
    return new Response(data, { headers })
  } finally {
    await file.close()
  }
}
export async function POST(request: Request) {
  if (!sameOriginRequest(request) || request.headers.get('x-director-render') !== 'ue-v1') return reject(403)
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return reject(401)
  const params = new URL(request.url).searchParams
  const workspace = params.get('workspaceId') ?? ''
  const canvas = params.get('canvasId') ?? ''
  if (![workspace, canvas].every((id) => /^[\w-]{1,128}$/u.test(id))) return reject(400)
  try {
    if (!(await permitted(cookie, workspace, canvas))) return reject(403)
    return await licensedModel()
  } catch {
    return reject(503)
  }
}
