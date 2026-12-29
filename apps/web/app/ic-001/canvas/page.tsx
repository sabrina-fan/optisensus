import { loadWorkbench } from '../../workbench/workbench-session.ts'
import { roleLabel } from '../../../lib/workbench-model.ts'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { selectToolWorkspaces } from '../../../lib/ic-tool-workspaces.ts'
import { buildShellNavigation } from '../../../lib/shell-navigation.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import type { WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { CanvasArchiveWorkbench, type CanvasWorkspaceOption } from './CanvasArchiveWorkbench.tsx'
import styles from './CanvasArchive.module.css'

export const metadata: Metadata = {
  title: '无限画布 · Optisensus',
  description: '在无限画布上编辑节点、连接素材和管理创作。',
}

export const dynamic = 'force-dynamic'

function CanvasNotice({ testId, title, message }: { testId: string; title: string; message: string }) {
  return (
    <main className={styles.page} data-testid={testId}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>无限画布</p>
        <h1>{title}</h1>
        <p className={styles.lede}>{message}</p>
      </header>
      <p>
        <a className={styles.button} href="/workbench">
          返回工作空间总览
        </a>
      </p>
    </main>
  )
}

function toWorkspaceOptions(entries: readonly WorkspaceEntry[]): CanvasWorkspaceOption[] {
  return entries.flatMap((workspace) => {
    const entry = workspace.workbenches.find((item) => item.workbench === 'ic')
    if (!entry?.role) return []
    return [
      {
        detail: { ...entry, workspace: { id: workspace.id, name: workspace.name }, role: entry.role },
        id: workspace.id,
        name: workspace.name,
        role: entry.entitlementId ? roleLabel(entry) : entry.role,
        canWrite: entry.canWrite,
        projects: entry.projects.map((project) => ({
          id: project.id,
          name: project.name,
          canWrite: project.canWrite,
        })),
      },
    ]
  })
}

type CanvasPageProps = {
  searchParams: Promise<{ workspaceId?: string | string[]; canvasId?: string | string[] }>
}

export default async function CanvasArchivePage({ searchParams }: CanvasPageProps) {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) {
    return (
      <CanvasNotice
        testId="canvas-archive-unavailable"
        title="画布项目暂不可用"
        message="业务服务配置错误，请稍后重试。"
      />
    )
  }
  const listed = await loadWorkspaceList(baseUrl, cookie)
  if (listed.kind === 'redirect') {
    redirect(listed.to)
    return null
  }
  if (listed.kind === 'unavailable') {
    return (
      <CanvasNotice testId="canvas-archive-unavailable" title="画布项目暂不可用" message={listed.message} />
    )
  }
  return renderLibrary(listed.kind === 'denied' ? [] : listed.data, await searchParams, baseUrl, cookie)
}

async function renderLibrary(
  entries: readonly WorkspaceEntry[],
  { workspaceId, canvasId }: Awaited<CanvasPageProps['searchParams']>,
  baseUrl: string,
  cookie: string,
) {
  if (
    canvasId !== undefined &&
    (typeof workspaceId !== 'string' || !workspaceId || typeof canvasId !== 'string' || !canvasId.trim())
  ) {
    return (
      <main className={styles.page}>
        <h1>无法打开此画布</h1>
        <p>请从画布库重新选择工作空间和画布。</p>
        <a className={styles.button} href="/ic-001/canvas">
          返回画布库
        </a>
      </main>
    )
  }
  const workspaces = selectToolWorkspaces(toWorkspaceOptions(entries), workspaceId)
  if (workspaces.length === 0) {
    return (
      <CanvasNotice
        testId="canvas-archive-denied"
        title="无权访问画布项目"
        message="当前账号没有可访问的 IC 工作空间。"
      />
    )
  }
  const session = await loadWorkbench(baseUrl, cookie)
  if (session.kind === 'redirect') redirect(session.to)
  if (session.kind !== 'data') {
    return (
      <CanvasNotice testId="canvas-archive-unavailable" title="画布项目暂不可用" message={session.message} />
    )
  }
  const { id, name, email } = session.data.user
  const identity = { id, name, email }
  return (
    <CanvasArchiveWorkbench
      key={JSON.stringify([id, workspaceId, canvasId])}
      user={identity}
      navigation={buildShellNavigation(entries)}
      workspaces={workspaces}
      canvasId={canvasId}
    />
  )
}
