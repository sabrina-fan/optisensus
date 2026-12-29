import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { JmMoney } from '../[workbench]/projects/[projectId]/narration/JmMoney.tsx'
import { NarrationWorkspace } from '../[workbench]/projects/[projectId]/narration/NarrationWorkspace.tsx'
import studio from '../[workbench]/projects/[projectId]/narration/studio.module.css'
import { NewProject } from '../NewProject.tsx'
import { projectHref } from '../project-links.ts'
import { ProjectPicker } from './ProjectPicker.tsx'
import styles from './start.module.css'

function ProjectNavigation({ detail, current }: { detail: WorkbenchDetail; current: string }) {
  const { workspace, projects } = detail
  return (
    <nav className={styles.navigation} aria-label="即梦项目">
      <ProjectPicker current={current} projects={projects} />
      {detail.canWrite && (
        <NewProject workspaceId={workspace.id} workspaceName={workspace.name} workbench="jm" />
      )}
    </nav>
  )
}

export function JmStart({ detail, projectId }: { detail: WorkbenchDetail; projectId: string | undefined }) {
  const { workspace, projects } = detail
  const project = projectId === undefined ? projects[0] : projects.find((item) => item.id === projectId)
  if (!project) return projects.length ? <p role="status">该项目不可用，请从项目列表重新选择。</p> : null
  const canWrite = project.canWrite && detail.canWrite
  return (
    <section className={studio.studio} aria-label="即梦创作区">
      <div className={styles.editor}>
        <JmMoney cny={process.env.OPTISENSUS_JM_BUDGET_PROTOCOL !== 'legacy'}>
          <NarrationWorkspace
            key={project.id}
            workspaceId={workspace.id}
            projectId={project.id}
            canWrite={canWrite}
            projectNavigation={<ProjectNavigation detail={detail} current={project.id} />}
          >
            <a
              className={styles.open}
              data-testid="jm-start-project"
              href={projectHref('jm', workspace.id, project.id)}
            >
              <span>{project.name}</span>
              <small>{canWrite ? '打开制作台' : '只读查看'}</small>
            </a>
          </NarrationWorkspace>
        </JmMoney>
      </div>
    </section>
  )
}
