import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { readSessionCookie } from '../../../lib/api-base.ts'
import { canRenderActor, validDirectorId, directorLabUser } from '../../../lib/ic-director-access.ts'
import { DirectorLab } from './DirectorLab.tsx'
import { DirectorStatusPage } from './DirectorStatusPage.tsx'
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
  const canvasHref = withQuery(
    '/ic-001/canvas',
    validDirectorId(workspaceId) ? workspaceId : undefined,
    validDirectorId(canvasId) ? canvasId : undefined,
  )
  if (!cookie) {
    return (
      <DirectorStatusPage
        kind="forbidden"
        testId="director-lab-login-required"
        title="登录后进入三维导演台"
        prompt="请登录后从有权编辑的画布进入导演台。"
        actions={[{ label: '前往登录', href: '/login', tone: 'primary' }]}
      />
    )
  }
  if (!validDirectorId(workspaceId) || !validDirectorId(canvasId)) {
    return (
      <DirectorStatusPage
        kind="forbidden"
        testId="director-lab-denied"
        title="无法进入三维导演台"
        prompt="链接缺少工作空间或画布信息，请从画布重新进入。"
        actions={[
          { label: '打开画布项目管理', href: '/ic-001/canvas', tone: 'primary' },
          { label: '返回工作空间总览', href: '/workbench' },
        ]}
      />
    )
  }
  try {
    if (!(await canRenderActor(cookie, workspaceId, canvasId))) {
      return (
        <DirectorStatusPage
          kind="forbidden"
          testId="director-lab-denied"
          title="无法进入三维导演台"
          prompt="当前账号不能编辑该画布，或该画布不属于已开通的 IC 工作空间。"
          actions={[
            { label: '打开画布项目管理', href: canvasHref, tone: 'primary' },
            { label: '返回工作空间总览', href: '/workbench' },
          ]}
        />
      )
    }
    const actor = await directorLabUser(cookie)
    if (!actor) {
      return (
        <DirectorStatusPage
          kind="forbidden"
          testId="director-lab-denied"
          title="无法进入三维导演台"
          prompt="当前登录状态已失效，请重新登录后再从可编辑的画布进入。"
          actions={[{ label: '重新登录', href: '/login', tone: 'primary' }]}
        />
      )
    }
    const scope = STORAGE_KEY + ':' + JSON.stringify([actor, workspaceId, canvasId])
    return <DirectorLab key={scope} scope={scope} workspaceId={workspaceId} canvasId={canvasId} />
  } catch {
    return (
      <DirectorStatusPage
        kind="unavailable"
        testId="director-lab-unavailable"
        title="暂时无法核对项目权限"
        prompt="暂时无法核对项目权限，请刷新重试。"
        actions={[
          {
            label: '重新检查',
            href: withQuery('/ic-005/director-lab', workspaceId, canvasId),
            tone: 'primary',
          },
          { label: '返回工作空间总览', href: '/workbench' },
        ]}
      />
    )
  }
}
