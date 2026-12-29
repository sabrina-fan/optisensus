import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { readSessionCookie } from '../../../lib/api-base.ts'
import { directorAccess, directorSession, validDirectorId } from '../../../lib/ic-director-access.ts'
import {
  DirectorAccessNotice,
  DirectorCanvasLinkInvalid,
  DirectorLoginRequired,
  DirectorSessionNotice,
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

function withQuery(path: string, workspaceId: string, canvasId: string): string {
  const query = new URLSearchParams({ workspaceId, canvasId })
  return `${path}?${query.toString()}`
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
  const retryHref = withQuery('/ic-005/director-lab', workspaceId, canvasId)
  try {
    const access = await directorAccess(cookie, workspaceId, canvasId)
    if (access.kind !== 'allowed') {
      return (
        <DirectorAccessNotice
          access={access}
          workspaceId={workspaceId}
          canvasId={canvasId}
          retryHref={retryHref}
        />
      )
    }
    const session = await directorSession(cookie)
    if (session.kind !== 'ok') return <DirectorSessionNotice session={session} retryHref={retryHref} />
    const scope = STORAGE_KEY + ':' + JSON.stringify([session.userId, workspaceId, canvasId])
    return <DirectorLab key={scope} scope={scope} workspaceId={workspaceId} canvasId={canvasId} />
  } catch {
    return (
      <DirectorAccessNotice
        access={{ kind: 'unavailable' }}
        workspaceId={workspaceId}
        canvasId={canvasId}
        retryHref={retryHref}
      />
    )
  }
}
