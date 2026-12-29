import type { Metadata } from 'next'
import { AppShell, StateView } from '@optisensus/ui'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'
import {
  loadProjectPage,
  type ProjectPageProps,
  type ProjectPageContext,
} from '../../../../../../lib/project-page-access.ts'
import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { ScriptVideoWorkspace } from './ScriptVideoWorkspace.tsx'
import styles from './script-video.module.css'

export const metadata: Metadata = {
  title: '脚本视频与示例副本 · Optisensus',
  description:
    '打开只读脚本视频示例，另存并修改个人副本，预览节点连线，经统一模型网关生成 AI 分镜与视频，隔离渲染、归档并下载。',
}

export const dynamic = 'force-dynamic'

type ScriptProject = ProjectPageContext['project']

export default async function ScriptVideoPage({ params, searchParams }: ProjectPageProps) {
  const query = await searchParams
  const loaded = await loadProjectPage(await params, query.workspaceId, 'ic')
  if (loaded.kind === 'denied') return <ScriptVideoDenied />
  if (loaded.kind === 'unavailable') return <ScriptVideoUnavailable message={loaded.message} />
  return <ScriptVideoPageView {...loaded.context} />
}

function ScriptVideoDenied() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="script-video-denied-shell">
      <div className="state-page">
        <StateView
          kind="forbidden"
          testId="script-video-denied"
          eyebrow="IC · 脚本视频与示例副本"
          title="无权访问脚本视频"
          description="脚本视频仅属于 IC 工作台，项目不存在或当前账号未被授予访问权限。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ScriptVideoUnavailable({ message }: { message: string }) {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="script-video-unavailable-shell">
      <div className="state-page">
        <StateView
          kind="error"
          testId="script-video-unavailable"
          eyebrow="IC · 脚本视频与示例副本"
          title="脚本视频暂不可用"
          description={message}
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}

function ScriptVideoPageMeta({ detail, project }: { detail: WorkbenchDetail; project: ScriptProject }) {
  const rows = [
    { label: '工作空间', text: detail.workspace.name, testId: 'script-video-workspace-name' },
    { label: '项目', text: project.name, testId: 'script-video-project-name' },
    {
      label: '操作权限',
      text: permissionLabel(project.canWrite),
      testId: 'script-video-permission',
      canWrite: project.canWrite,
    },
  ]
  return (
    <dl className={styles.meta}>
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd
            data-testid={row.testId}
            {...(row.canWrite === undefined ? {} : { 'data-can-write': String(row.canWrite) })}
          >
            {row.text}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function ScriptVideoPageView({ detail, project, navigation, activeKey }: ProjectPageContext) {
  const backHref = `/workbench/ic?workspaceId=${encodeURIComponent(detail.workspace.id)}`
  const cardProps = {
    'data-testid': 'script-video-page',
    'data-workspace-id': detail.workspace.id,
    'data-project-id': project.id,
    'data-can-write': String(project.canWrite),
  }
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section className={styles.card} {...cardProps}>
        <header className={styles.header}>
          <div>
            <h1>脚本视频</h1>
            <ScriptVideoPageMeta detail={detail} project={project} />
          </div>
          <div className={styles.links}>
            <a href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(detail.workspace.id) + '#ic-data'}>
              浏览随包创作资料
            </a>
            <a className="os-button os-button--ghost" href={backHref} data-testid="back-to-workbench">
              返回工作台
            </a>
          </div>
        </header>
        <ScriptVideoWorkspace
          workspaceId={detail.workspace.id}
          projectId={project.id}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
