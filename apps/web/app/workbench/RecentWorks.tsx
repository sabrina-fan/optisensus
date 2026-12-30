import type { WorkbenchEntry } from '../../lib/workbench-model.ts'
import { UpdatedTime } from './[workbench]/StudioEntries.tsx'
import { RecentCanvases } from './ic-start/RecentCanvases.tsx'
import { ProjectThumbnail } from './ProjectThumbnail.tsx'
import { projectHref } from './project-links.ts'
import styles from './home.module.css'

export function RecentWorks({ workspaceId, entries }: { workspaceId: string; entries: WorkbenchEntry[] }) {
  const groups = entries.map((entry) => ({
    ...entry,
    projects: entry.projects.toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  }))
  const latest = ({ projects }: WorkbenchEntry) =>
    projects[0] ? Date.parse(projects[0].updatedAt) : -Infinity
  groups.sort((a, b) => latest(b) - latest(a))
  const count = groups.reduce((total, entry) => total + entry.projects.length, 0)
  return (
    <section className={styles.recent} aria-label="继续创作">
      {entries.some((entry) => entry.workbench === 'ic') && <RecentCanvases workspaceId={workspaceId} />}
      <div className={styles.worksHead}>
        <h3>我的作品</h3>
        {count > 0 && <span>{count} 个项目 · 按工作台分组</span>}
      </div>
      <div className={styles.gallery}>
        {groups.map((entry) => (
          <Projects key={entry.workbench} workspaceId={workspaceId} entry={entry} />
        ))}
      </div>
    </section>
  )
}

function Projects({ workspaceId, entry }: { workspaceId: string; entry: WorkbenchEntry }) {
  const { projects } = entry
  const kind = { ic: '图片工作流', cy: '工程剪辑', jm: '口播与带看' }[entry.workbench]
  return (
    <ul
      className={styles.projects}
      aria-label={kind}
      data-testid="project-list"
      data-workbench={entry.workbench}
      data-workspace-id={workspaceId}
    >
      {projects.length === 0 && <li data-testid="project-empty">{kind} · 暂无项目</li>}
      {projects.map((project) => {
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
                  {kind} · <UpdatedTime value={project.updatedAt} dateOnly />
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
