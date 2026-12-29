import { ProjectToolbar, ProjectContext } from '../../../../blocks/WorkspaceBlocks.tsx'
import blocks from '../../../../blocks/WorkspaceBlocks.module.css'
import { permissionLabel } from '../../../../../../lib/workbench-model.ts'
import styles from './studio.module.css'
import { hypitSessionKey } from '../../../../../../lib/hypit-session.ts'
import { cookies } from 'next/headers.js'
import { redirect, notFound } from 'next/navigation.js'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../../lib/api-base.ts'
import { loadWorkbenchAccess, loadWorkspaceList } from '../../../../../../lib/workbench-access.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../../../../lib/shell-navigation.ts'
import { Studio } from './Studio.tsx'
const EMPTY_NAVIGATION = buildShellNavigation([])

export const metadata = { title: 'Hypit 视频复刻 · Optisensus' }
type Props = {
  params: Promise<{ workbench: string; projectId: string }>
  searchParams: Promise<{ workspaceId?: string }>
}

export default async function HypitPage(props: Props) {
  const { workbench, projectId } = await props.params
  const { workspaceId } = await props.searchParams
  const cookie = readSessionCookie(await cookies())
  if (!cookie) redirect('/login')
  const base = resolveBusinessApiBase()
  if (!base || workbench !== 'ic' || typeof workspaceId !== 'string') notFound()
  const access = await loadWorkbenchAccess(base, cookie, workbench, workspaceId)
  if (access.kind === 'redirect') redirect(access.to)
  if (access.kind !== 'data') notFound()
  const project = access.data.projects.find((item) => item.id === projectId)
  if (!project) notFound()
  const list = await loadWorkspaceList(base, cookie)
  const navigation = list.kind === 'data' ? buildShellNavigation(list.data) : EMPTY_NAVIGATION
  const key = hypitSessionKey(cookie, workspaceId, projectId)
  const permission = { canWrite: project.canWrite, label: permissionLabel(project.canWrite) }
  return (
    <WorkbenchShell navigation={navigation} activeKey={workbenchNavigationKey(workspaceId, 'ic')}>
      <section className={blocks.workspace + ' ' + styles.surface}>
        <ProjectToolbar
          title="Hypit 视频复刻"
          context={
            <ProjectContext
              prefix="hypit"
              workspace={access.data.workspace.name}
              project={project.name}
              permission={permission}
            />
          }
          actions={
            <>
              <a href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(workspaceId) + '#ic-data'}>
                浏览随包创作资料
              </a>
              <a href={'/workbench/ic?workspaceId=' + encodeURIComponent(workspaceId)}>返回工作台</a>
            </>
          }
        />
        <Studio
          key={key}
          storageKey={key}
          workspaceId={workspaceId}
          projectId={projectId}
          canWrite={project.canWrite}
        />
      </section>
    </WorkbenchShell>
  )
}
