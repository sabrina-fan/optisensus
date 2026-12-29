import type { WorkbenchEntry } from '../../lib/workbench-model.ts'
import { RecentCanvases } from './ic-start/RecentCanvases.tsx'
import { ProjectThumbnail } from './ProjectThumbnail.tsx'
import { projectHref } from './project-links.ts'
import styles from './home.module.css'

export function RecentWorks({ workspaceId, entries }: { workspaceId: string; entries: WorkbenchEntry[] }) {
  return (
    <section className={styles.recent} aria-label="继续创作">
      {entries.some((entry) => entry.workbench === 'ic') && <RecentCanvases workspaceId={workspaceId} />}
      <h3>最近作品</h3>
      <div className={styles.gallery}>
        {entries.map((entry) => (
          <Projects key={entry.workbench} workspaceId={workspaceId} entry={entry} />
        ))}
      </div>
    </section>
  )
}

function Projects({ workspaceId, entry }: { workspaceId: string; entry: WorkbenchEntry }) {
  const ordered = [...entry.projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  const kind = { ic: '图片工作流', cy: '工程剪辑', jm: '口播与带看' }[entry.workbench]
  return (
    <ul
      className={styles.projects}
      aria-label={kind}
      data-testid="project-list"
      data-workbench={entry.workbench}
      data-workspace-id={workspaceId}
    >
      {ordered.length === 0 && <li data-testid="project-empty">{kind} · 暂无项目</li>}
      {ordered.map((project) => {
        const action = project.canWrite && entry.canWrite ? '继续创作' : '查看作品'
        return (
          <li key={project.id}>
            <a data-resume-project href={projectHref(entry.workbench, workspaceId, project.id)}>
              <span className={styles.continue}>
                {action}
                <span className={styles.hidden}> · </span>
              </span>
              <span className={styles.projectInfo}>
                <strong
                  data-testid="project-item"
                  data-project-id={project.id}
                  data-can-write={String(project.canWrite && entry.canWrite)}
                >
                  {project.name}
                </strong>
                <small>
                  {kind} · <time dateTime={project.updatedAt}>{project.updatedAt.slice(0, 10)}</time>
                </small>
              </span>
              <ProjectThumbnail workspaceId={workspaceId} kind={entry.workbench} project={project} />
            </a>
          </li>
        )
      })}
    </ul>
  )
}
