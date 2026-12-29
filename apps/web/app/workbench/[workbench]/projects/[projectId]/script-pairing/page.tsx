import layout from '../library/copy-layout.module.css'
import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation.js'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import { workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import {
  loadProjectPage,
  type ProjectPageContext,
  type ProjectPageProps,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { ScriptPairingWorkspace } from './ScriptPairingWorkspace.tsx'

export const metadata: Metadata = {
  title: '原片配稿与缺稿转写 · Optisensus',
  description:
    '多选原片并分别匹配同名 TXT/MD 文案；同名多份待用户选择；缺稿时可转写原声，校订并保存带时间的底稿。',
}

export const dynamic = 'force-dynamic'

export default async function ScriptPairingPage({ params, searchParams }: ProjectPageProps) {
  const loaded = await loadProjectPage(await params, (await searchParams).workspaceId, 'cy')
  if (loaded.kind === 'redirect') {
    redirect(loaded.to)
    return null
  }
  if (loaded.kind === 'denied') return <ScriptPairingDenied />
  if (loaded.kind === 'unavailable') return <ScriptPairingUnavailable message={loaded.message} />
  return (
    <ScriptPairingPageView detail={loaded.detail} project={loaded.project} navigation={loaded.navigation} />
  )
}

function ScriptPairingDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="script-pairing-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="script-pairing-denied"
          eyebrow="CY · 原片配稿"
          title="无权访问该原片配稿"
          description="原片配稿仅属于 CY 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ScriptPairingUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="script-pairing-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="script-pairing-unavailable"
          eyebrow="CY · 原片配稿"
          title="原片配稿暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ScriptPairingPageMeta({
  detail,
  project,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
}) {
  return (
    <dl className={layout.context}>
      <div>
        <dt>工作空间</dt>
        <dd data-testid="script-pairing-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="script-pairing-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="script-pairing-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function ScriptPairingPageView({ detail, project, navigation }: ProjectPageContext) {
  return (
    <WorkbenchShell
      mainClassName={layout.main}
      navigation={navigation}
      activeKey={workbenchNavigationKey(detail.workspace.id, 'cy')}
    >
      <section
        className={`os-card workbench-card detail-card ${layout.shell}`}
        data-testid="script-pairing-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-can-write={String(project.canWrite)}
      >
        <header className={layout.heading}>
          <h1>原片配稿</h1>
          <a
            className="os-button os-button--ghost back-link"
            href={`/workbench/cy?workspaceId=${encodeURIComponent(detail.workspace.id)}`}
            data-testid="back-to-workbench"
          >
            返回工作台
          </a>
        </header>
        <ScriptPairingPageMeta detail={detail} project={project} />
        <CyProjectNav workspaceId={detail.workspace.id} projectId={project.id} current="script-pairing" />
        <ScriptPairingWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
