import type { WorkbenchDetail, ProjectSummary } from '../../../lib/workbench-model.ts'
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
    <nav className={styles.navigation} aria-label="即梦项目" data-jm-project-nav="">
      {projects.length > 1 ? (
        <ProjectPicker current={current} projects={projects} />
      ) : (
        <a href="#jm-projects">项目管理</a>
      )}
      {detail.canWrite && (
        <span className={styles.newProject} data-jm-new-project="">
          <NewProject workspaceId={workspace.id} workspaceName={workspace.name} workbench="jm" />
        </span>
      )}
    </nav>
  )
}

export function JmStart({ detail, project }: { detail: WorkbenchDetail; project: ProjectSummary }) {
  const { workspace } = detail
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
            <div className={styles.tools}>
              <a
                className={styles.open}
                data-testid="jm-start-project"
                href={projectHref('jm', workspace.id, project.id)}
              >
                <span>{project.name}</span>
                <small>{canWrite ? '打开制作台' : '只读查看'}</small>
              </a>
              {detail.projects.length > 1 && <a href="#jm-projects">项目管理</a>}
            </div>
          </NarrationWorkspace>
        </JmMoney>
      </div>
    </section>
  )
}
