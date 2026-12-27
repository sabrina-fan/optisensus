import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { selectToolWorkspaces, type ToolPageProps } from '../../../lib/ic-tool-workspaces.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import type { WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { CanvasArchiveWorkbench, type CanvasWorkspaceOption } from './CanvasArchiveWorkbench.tsx'
import styles from './CanvasArchive.module.css'

export const metadata: Metadata = {
  title: '画布项目管理 · Optisensus',
  description: '无限画布项目的归档导入、导出与往返核对页面。',
}

export const dynamic = 'force-dynamic'

function CanvasNotice({ testId, title, message }: { testId: string; title: string; message: string }) {
  return (
    <main className={styles.page} data-testid={testId}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>IC-001 · 无限画布</p>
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
    if (!entry) return []
    return [
      {
        detail: { ...entry, workspace: { id: workspace.id, name: workspace.name }, role: workspace.role },
        id: workspace.id,
        name: workspace.name,
        role: workspace.role,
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

export default async function CanvasArchivePage({ searchParams }: ToolPageProps) {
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
  if (listed.kind === 'denied') {
    return (
      <CanvasNotice
        testId="canvas-archive-denied"
        title="无权访问画布项目"
        message="当前账号没有可访问的 IC 工作空间。"
      />
    )
  }
  const workspaces = selectToolWorkspaces(toWorkspaceOptions(listed.data), (await searchParams).workspaceId)
  if (workspaces.length === 0) {
    return (
      <CanvasNotice
        testId="canvas-archive-denied"
        title="无权访问画布项目"
        message="当前账号没有可访问的 IC 工作空间。"
      />
    )
  }
  return <CanvasArchiveWorkbench workspaces={workspaces} />
}
