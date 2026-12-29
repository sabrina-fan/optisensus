import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { readSessionCookie } from '../../../lib/api-base.ts'
import { canRenderActor, validDirectorId, directorLabUser } from '../../../lib/ic-director-access.ts'
import {
  DirectorCanvasAccessDenied,
  DirectorCanvasLinkInvalid,
  DirectorLoginRequired,
  DirectorPermissionUnavailable,
  DirectorSessionExpired,
} from './DirectorAccessStates.tsx'
import { DirectorLab } from './DirectorLab.tsx'
import { STORAGE_KEY } from './model.ts'

export const metadata: Metadata = {
  title: '三维导演台 · Optisensus',
}

export const dynamic = 'force-dynamic'

type QueryValue = string | string[] | undefined

function text(value: QueryValue): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function withQuery(path: string, workspaceId: string | undefined, canvasId: string | undefined): string {
  const query = new URLSearchParams()
  if (workspaceId) query.set('workspaceId', workspaceId)
  if (canvasId) query.set('canvasId', canvasId)
  const value = query.toString()
  return value ? `${path}?${value}` : path
}

export default async function DirectorLabPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, QueryValue>>
}) {
  const query = await searchParams
  const workspaceId = text(query.workspaceId)
  const canvasId = text(query.canvasId)
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return <DirectorLoginRequired />
  if (!validDirectorId(workspaceId) || !validDirectorId(canvasId)) return <DirectorCanvasLinkInvalid />
  try {
    if (!(await canRenderActor(cookie, workspaceId, canvasId))) {
      return <DirectorCanvasAccessDenied canvasHref={withQuery('/ic-001/canvas', workspaceId, canvasId)} />
    }
    const actor = await directorLabUser(cookie)
    if (!actor) return <DirectorSessionExpired />
    const scope = STORAGE_KEY + ':' + JSON.stringify([actor, workspaceId, canvasId])
    return <DirectorLab key={scope} scope={scope} workspaceId={workspaceId} canvasId={canvasId} />
  } catch {
    return (
      <DirectorPermissionUnavailable retryHref={withQuery('/ic-005/director-lab', workspaceId, canvasId)} />
    )
  }
}
