import type { ProjectSummary } from '../../../lib/workbench-model.ts'
import { projectHref } from '../project-links.ts'
import styles from './start.module.css'

export function JmStart({
  workspaceId,
  project,
  canWrite,
}: {
  workspaceId: string
  project: ProjectSummary
  canWrite: boolean
}) {
  return (
    <a
      className={styles.open}
      data-testid="jm-start-project"
      href={projectHref('jm', workspaceId, project.id)}
    >
      <span>{project.name}</span>
      <small>{canWrite ? '打开制作台' : '只读查看'}</small>
    </a>
  )
}
