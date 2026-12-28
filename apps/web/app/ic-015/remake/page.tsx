import { roleLabel } from '../../../lib/workbench-model.ts'
import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { selectToolWorkspaces, type ToolPageProps } from '../../../lib/ic-tool-workspaces.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import type { RemakeWorkspaceOption } from '../../../lib/remake-types.ts'
import { RemakeWorkbench } from './RemakeWorkbench.tsx'
import styles from './Remake.module.css'

export const metadata: Metadata = {
  title: '视频复刻 · 参考片取帧 · Optisensus',
  description: '在无限画布项目中导入参考片、锁定源版本并按指定时间点取帧。',
}

export const dynamic = 'force-dynamic'

function RemakeNotice({ testId, title, message }: { testId: string; title: string; message: string }) {
  return (
    <main className={styles.page} data-testid={testId}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>IC-015 · 视频复刻</p>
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

export default async function RemakePage({ searchParams }: ToolPageProps) {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) {
    return (
      <RemakeNotice
        testId="remake-unavailable"
        title="视频复刻暂不可用"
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
    return <RemakeNotice testId="remake-unavailable" title="视频复刻暂不可用" message={listed.message} />
  }
  if (listed.kind === 'denied') {
    return (
      <RemakeNotice
        testId="remake-denied"
        title="无权访问视频复刻"
        message="当前账号没有可访问的 IC 工作空间。"
      />
    )
  }
  const options: RemakeWorkspaceOption[] = listed.data.flatMap((workspace) => {
    const entry = workspace.workbenches.find((item) => item.workbench === 'ic')
    if (!entry?.role) return []
    return [
      {
        id: workspace.id,
        name: workspace.name,
        role: entry.entitlementId ? roleLabel(entry) : entry.role,
        canWrite: entry.canWrite,
      },
    ]
  })
  const workspaces = selectToolWorkspaces(options, (await searchParams).workspaceId)
  if (workspaces.length === 0) {
    return (
      <RemakeNotice
        testId="remake-denied"
        title="无权访问视频复刻"
        message="当前账号没有可访问的 IC 工作空间。"
      />
    )
  }
  return <RemakeWorkbench workspaces={workspaces} />
}
