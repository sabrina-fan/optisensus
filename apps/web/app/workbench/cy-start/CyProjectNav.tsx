import { cyProjectLink, modules, type CyTool } from './cy-links.ts'
import styles from './project.module.css'

const tools = [
  ...modules,
  ['library', '素材库'],
  ['frame-jobs', '取帧批注'],
  ['history', '历史成片'],
  ['script-pairing', '原片配稿'],
  ['manuscript', '原稿校对'],
  ['reference-proposals', '参考片研究'],
  ['edit-approvals', '截图与样片审批'],
] as const

export function CyProjectNav({
  workspaceId,
  projectId,
  current,
}: {
  workspaceId: string
  projectId: string
  current: CyTool
}) {
  return (
    <nav className={styles.tools} aria-label="项目导航">
      {tools.map(([tool, title]) => (
        <a
          key={tool}
          aria-current={current === tool ? 'page' : undefined}
          href={cyProjectLink(workspaceId, projectId, tool)}
        >
          {title}
        </a>
      ))}
    </nav>
  )
}
