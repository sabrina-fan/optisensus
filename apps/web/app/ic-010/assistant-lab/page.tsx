import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { AssistantLab } from './AssistantLab.tsx'
import type { AssistantWorkspaceOption } from './assistant-types.ts'
import styles from './AssistantLab.module.css'

export const metadata: Metadata = {
  title: '画布助手 · Optisensus',
  description: '无限画布助手、独立 MCP 工具授权、变更确认撤销与审计页面。',
}

export const dynamic = 'force-dynamic'

type PageProps = {
  searchParams: Promise<{ workspaceId?: string | string[] }>
}

function Notice({ testId, title, message }: { testId: string; title: string; message: string }) {
  return (
    <main className={styles.noticePage} data-testid={testId}>
      <h1>{title}</h1>
      <p>{message}</p>
      <p>
        <a href="/workbench">返回工作空间总览</a>
      </p>
    </main>
  )
}

function requestedWorkspaceId(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined
  return typeof value === 'string' ? value : ''
}

type WorkspaceListData = Extract<Awaited<ReturnType<typeof loadWorkspaceList>>, { kind: 'data' }>['data']

function icWorkspaceOptions(workspaces: WorkspaceListData): AssistantWorkspaceOption[] {
  return workspaces.flatMap((workspace) => {
    const entry = workspace.workbenches.find((item) => item.workbench === 'ic')
    if (!entry?.role) return []
    return [{ id: workspace.id, name: workspace.name, role: entry.role, canWrite: entry.canWrite }]
  })
}

function initialWorkspaceId(
  workspaces: readonly AssistantWorkspaceOption[],
  requested: string | undefined,
): string {
  return workspaces.some((item) => item.id === requested) ? (requested as string) : (workspaces[0]?.id ?? '')
}

export default async function AssistantLabPage({ searchParams }: PageProps) {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) {
    return (
      <Notice
        testId="assistant-lab-unavailable"
        title="画布助手暂不可用"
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
    return <Notice testId="assistant-lab-unavailable" title="画布助手暂不可用" message={listed.message} />
  }
  if (listed.kind === 'denied') {
    return (
      <Notice
        testId="assistant-lab-denied"
        title="无权访问画布助手"
        message="当前账号没有可访问的 IC 工作空间。"
      />
    )
  }
  const workspaces = icWorkspaceOptions(listed.data)
  if (workspaces.length === 0) {
    return (
      <Notice
        testId="assistant-lab-denied"
        title="无权访问画布助手"
        message="当前账号没有可访问的 IC 工作空间。"
      />
    )
  }
  const query = await searchParams
  const requested = requestedWorkspaceId(query.workspaceId)
  return (
    <AssistantLab workspaces={workspaces} initialWorkspaceId={initialWorkspaceId(workspaces, requested)} />
  )
}
