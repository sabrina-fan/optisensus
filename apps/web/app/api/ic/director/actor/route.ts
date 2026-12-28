import { canRenderActor, validDirectorId } from '../../../../../lib/ic-director-access.ts'
import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { cookies } from 'next/headers.js'
import { readSessionCookie } from '../../../../../lib/api-base.ts'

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
  if (!validDirectorId(workspace) || !validDirectorId(canvas)) return reject(400)
  try {
    if (!(await canRenderActor(cookie, workspace, canvas))) return reject(403)
    return await licensedModel()
  } catch {
    return reject(503)
  }
}
