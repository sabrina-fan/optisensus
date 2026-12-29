import { permissionLabel, type WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { cyProjectLink, modules } from './cy-links.ts'
import { CyProjectNav } from './CyProjectNav.tsx'
import styles from './entry.module.css'

type Module = (typeof modules)[number][0]
type Props = {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  current: Module
}

function ProjectContext({ detail, project, current }: Props) {
  const prefix = current === 'books' ? 'book-studio' : current
  return (
    <div className={styles.context}>
      <span data-testid={prefix + '-workspace-name'}>{detail.workspace.name}</span>
      <span aria-hidden="true">/</span>
      <span data-testid={prefix + '-project-name'}>{project.name}</span>
      <span className={styles.access} data-testid={prefix + '-permission'} data-can-write={project.canWrite}>
        {permissionLabel(project.canWrite)}
      </span>
    </div>
  )
}

function ProjectActions({ workspaceId, projectId, current }: React.ComponentProps<typeof CyProjectNav>) {
  return (
    <div className={styles.actions}>
      <a href={cyProjectLink(workspaceId, projectId, 'history')}>历史成片</a>
      <button type="button" popoverTarget="cy-tools">
        项目导航 <span aria-hidden="true">⌄</span>
      </button>
      <div className={styles.menu} popover="auto" id="cy-tools">
        <CyProjectNav workspaceId={workspaceId} projectId={projectId} current={current} />
      </div>
    </div>
  )
}

export function CyProjectHeader(props: Props) {
  const { detail, project, current } = props
  const workspaceId = detail.workspace.id
  return (
    <header className={styles.header}>
      <a
        className={styles.back}
        href={'/workbench/cy?' + new URLSearchParams({ workspaceId })}
        data-testid="back-to-workbench"
      >
        ← 工作台
      </a>
      <h1>{modules.find(([key]) => key === current)?.[1]}</h1>
      <ProjectContext {...props} />
      <ProjectActions workspaceId={workspaceId} projectId={project.id} current={current} />
    </header>
  )
}
