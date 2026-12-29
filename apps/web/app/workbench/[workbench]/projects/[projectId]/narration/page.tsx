import { createHash } from 'node:crypto'
import { JmMoney } from './JmMoney.tsx'
import { AppShell, StateView } from '@optisensus/ui'
import type { Metadata } from 'next'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import {
  requireProjectSession,
  loadProjectForSession,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel, roleLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import studio from './studio.module.css'
import { NarrationWorkspace } from './NarrationWorkspace.tsx'
import { DeliveryPanel } from '../../../../DeliveryPanel.tsx'
import { DraftPanel } from '../../../../draft/DraftPanel.tsx'

export const metadata: Metadata = {
  title: '即梦口播任务 · Optisensus',
  description: '按平台身份查看授权视频生成模型、预算与撤权状态，建立、保存并重开可编辑的口播任务草稿。',
}

export const dynamic = 'force-dynamic'

export default async function NarrationPage({ params, searchParams }: ProjectPageProps) {
  const query = await searchParams
  const session = await requireProjectSession()
  const loaded = await loadProjectForSession(session, await params, query.workspaceId, 'jm')
  if (loaded.kind === 'denied') return <NarrationDenied />
  if (loaded.kind === 'unavailable') return <NarrationUnavailable message={loaded.message} />
  const { detail, project } = loaded.context
  const sessionKey = createHash('sha256')
    .update(JSON.stringify(['jm', session.cookie, detail.workspace.id, project.id]))
    .digest('hex')
  return <NarrationPageView {...loaded.context} key={sessionKey} />
}

function NarrationDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="narration-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="narration-denied"
          eyebrow="JM · 即梦自动生成工作台"
          title="无权访问该项目的口播任务"
          description="项目不存在，或当前账号未被授予该即梦项目的访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function NarrationUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="narration-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="narration-unavailable"
          eyebrow="JM · 即梦自动生成工作台"
          title="口播任务暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function NarrationPageMeta({
  detail,
  project,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
}) {
  return (
    <dl className={studio.metadata}>
      <div>
        <dt>工作空间</dt>
        <dd data-testid="narration-workspace-name">{detail.workspace.name}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="narration-project-name">{project.name}</dd>
      </div>
      <div>
        <dt>成员角色</dt>
        <dd data-testid="narration-role" data-role={detail.role}>
          {roleLabel(detail)}
        </dd>
      </div>
      <div>
        <dt>操作权限</dt>
        <dd data-testid="narration-permission" data-can-write={String(project.canWrite)}>
          {permissionLabel(project.canWrite)}
        </dd>
      </div>
    </dl>
  )
}

function NarrationPageHeader({
  detail,
  project,
  query,
}: {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  query: string
}) {
  return (
    <header className={studio.header}>
      <div>
        <NarrationPageMeta detail={detail} project={project} />
      </div>
      <div className={studio.links}>
        <a
          className="os-button os-button--ghost"
          href={`/workbench/jm/projects/${project.id}/workflows?workspaceId=${query}`}
          data-testid="narration-workflow-link"
        >
          创作工作流
        </a>
        <a
          className="os-button os-button--ghost back-link"
          href={`/workbench/jm?workspaceId=${query}`}
          data-testid="back-to-workbench"
        >
          返回工作台
        </a>
      </div>
    </header>
  )
}

function NarrationPanels({ detail }: { detail: WorkbenchDetail }) {
  return (
    <>
      <details className="os-card workbench-card" data-testid="narration-delivery-section">
        <summary>作品交付归档</summary>
        <DeliveryPanel detail={detail} />
      </details>
      <details className="os-card workbench-card" data-testid="narration-drafts-section">
        <summary>离线草稿与恢复</summary>
        <DraftPanel detail={detail} />
      </details>
    </>
  )
}

function NarrationPageView({ detail, project, navigation, activeKey }: ProjectPageContext) {
  const query = encodeURIComponent(detail.workspace.id)
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section
        className={studio.studio}
        data-testid="narration-page"
        data-workspace-id={detail.workspace.id}
        data-project-id={project.id}
        data-workbench="jm"
        data-role={detail.role}
        data-can-write={String(project.canWrite)}
      >
        <JmMoney cny={process.env.OPTISENSUS_JM_BUDGET_PROTOCOL !== 'legacy'}>
          <NarrationWorkspace
            key={JSON.stringify([detail.workspace.id, project.id])}
            workspaceId={detail.workspace.id}
            projectId={project.id}
            canWrite={project.canWrite}
          >
            <NarrationPageHeader detail={detail} project={project} query={query} />
          </NarrationWorkspace>
        </JmMoney>
        <NarrationPanels detail={detail} />
      </section>
    </WorkbenchShell>
  )
}
