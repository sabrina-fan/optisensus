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
export function CyProjectHeader({ detail, project, current }: Props) {
  const workspace = detail.workspace
  const title = modules.find(([key]) => key === current)?.[1]
  const prefix = current === 'books' ? 'book-studio' : current
  return (
    <header className={styles.header}>
      <a
        className={styles.back}
        href={'/workbench/cy?' + new URLSearchParams({ workspaceId: workspace.id })}
        data-testid="back-to-workbench"
      >
        ← 工作台
      </a>
      <div className={styles.title}>
        <small>
          CY · STUDIO　/　<span data-testid={prefix + '-workspace-name'}>{workspace.name}</span>
        </small>
        <h1>
          {title}
          <span data-testid={prefix + '-project-name'}>{project.name}</span>
        </h1>
      </div>
      <span className={styles.access} data-testid={prefix + '-permission'} data-can-write={project.canWrite}>
        {permissionLabel(project.canWrite)}
      </span>
      <div className={styles.actions}>
        <a href={cyProjectLink(workspace.id, project.id, 'history')}>历史成片</a>
        <button type="button" popoverTarget="cy-tools">
          项目导航 ⌄
        </button>
        <div className={styles.menu} popover="auto" id="cy-tools">
          <CyProjectNav workspaceId={workspace.id} projectId={project.id} current={current} />
        </div>
      </div>
    </header>
  )
}
