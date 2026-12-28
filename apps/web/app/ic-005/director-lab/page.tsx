import { cookies } from 'next/headers.js'
import { readSessionCookie } from '../../../lib/api-base.ts'
import { canRenderActor, validDirectorId, directorLabUser } from '../../../lib/ic-director-access.ts'
import { DirectorLab } from './DirectorLab.tsx'
import { STORAGE_KEY } from './model.ts'

export const dynamic = 'force-dynamic'

export default async function DirectorLabPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { workspaceId, canvasId } = await searchParams
  const cookie = readSessionCookie(await cookies())
  const denied = <p role="alert">请登录后从有权编辑的画布进入导演台。</p>
  if (!cookie || !validDirectorId(workspaceId) || !validDirectorId(canvasId)) return denied
  try {
    if (!(await canRenderActor(cookie, workspaceId, canvasId))) return denied
    const actor = await directorLabUser(cookie)
    if (!actor) return denied
    const scope = STORAGE_KEY + ':' + JSON.stringify([actor, workspaceId, canvasId])
    return <DirectorLab key={scope} scope={scope} workspaceId={workspaceId} canvasId={canvasId} />
  } catch {
    return <p role="alert">暂时无法核对项目权限，请刷新重试。</p>
  }
}
