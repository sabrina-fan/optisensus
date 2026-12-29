import {
  requireProjectSession,
  loadProjectForSession,
  type ProjectPageProps,
} from '../../../../../../lib/project-page-access.ts'
import { ProjectToolbar, ProjectContext } from '../../../../blocks/WorkspaceBlocks.tsx'
import blocks from '../../../../blocks/WorkspaceBlocks.module.css'
import { permissionLabel } from '../../../../../../lib/workbench-model.ts'
import styles from './studio.module.css'
import { hypitSessionKey } from '../../../../../../lib/hypit-session.ts'
import { notFound } from 'next/navigation.js'
import { WorkbenchShell } from '../../../../WorkbenchShell.tsx'
import { Studio } from './Studio.tsx'

export const metadata = { title: 'Hypit 视频复刻 · Optisensus' }

export default async function HypitPage(props: ProjectPageProps) {
  const route = await props.params
  const { workbench, projectId } = route
  const { workspaceId } = await props.searchParams
  const session = await requireProjectSession()
  if (workbench !== 'ic' || typeof workspaceId !== 'string') notFound()
  const loaded = await loadProjectForSession(session, route, workspaceId, 'ic')
  if (loaded.kind !== 'ready') notFound()
  const { detail, project, navigation, activeKey } = loaded.context
  const key = hypitSessionKey(session.cookie, workspaceId, projectId)
  const permission = { canWrite: project.canWrite, label: permissionLabel(project.canWrite) }
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      <section className={blocks.workspace + ' ' + styles.surface}>
        <ProjectToolbar
          title="Hypit 视频复刻"
          context={
            <ProjectContext
              prefix="hypit"
              workspace={detail.workspace.name}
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
