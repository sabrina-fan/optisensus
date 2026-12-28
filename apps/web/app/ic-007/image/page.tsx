import { directorLabUser } from '../../../lib/ic-director-access.ts'
import { roleLabel } from '../../../lib/workbench-model.ts'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import type { ImageCreationWorkspaceOption } from '../../../lib/image-creation-types.ts'
import { selectToolWorkspaces, type ToolPageProps } from '../../../lib/ic-tool-workspaces.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import { ImageCreationWorkbench } from './ImageCreationWorkbench.tsx'
import styles from './ImageCreation.module.css'

export const metadata: Metadata = {
  title: 'AI 图片创作 · 比例、数量与参考图 · Optisensus',
  description: '在无限画布项目中保留提示词与参考图，经统一模型网关生成并核对张数、归档与用量。',
}

export const dynamic = 'force-dynamic'

function CreationNotice({ testId, title, message }: { testId: string; title: string; message: string }) {
  return (
    <main className={styles.page} data-testid={testId}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>IC-007 · AI 图片创作</p>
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

function icWorkspacesOf(
  actorId: string,
  listed: Awaited<ReturnType<typeof loadWorkspaceList>>,
): ImageCreationWorkspaceOption[] | null {
  if (listed.kind !== 'data') return null
  return listed.data.flatMap((workspace) => {
    const entry = workspace.workbenches.find((item) => item.workbench === 'ic')
    if (!entry?.role) return []
    return [
      {
        id: workspace.id,
        storageScope: JSON.stringify([actorId, workspace.id, entry.entitlementId]),
        name: workspace.name,
        role: entry.entitlementId ? roleLabel(entry) : entry.role,
        canWrite: entry.canWrite,
      },
    ]
  })
}

export default async function ImageCreationPage({ searchParams }: ToolPageProps) {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) {
    return (
      <CreationNotice
        testId="image-creation-unavailable"
        title="AI 图片创作暂不可用"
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
      <CreationNotice
        testId="image-creation-unavailable"
        title="AI 图片创作暂不可用"
        message={listed.message}
      />
    )
  }
  const actorId = await directorLabUser(cookie).catch(() => undefined)
  if (!actorId) {
    return (
      <CreationNotice
        testId="image-creation-unavailable"
        title="AI 图片创作暂不可用"
        message="无法确认当前账号，请重新登录后再试。"
      />
    )
  }
  const workspaces = selectToolWorkspaces(
    icWorkspacesOf(actorId, listed) ?? [],
    (await searchParams).workspaceId,
  )
  if (workspaces.length === 0) {
    return (
      <CreationNotice
        testId="image-creation-denied"
        title="无权访问 AI 图片创作"
        message="当前账号没有可访问的无限画布工作空间。"
      />
    )
  }
  return <ImageCreationWorkbench key={actorId} workspaces={workspaces} />
}
