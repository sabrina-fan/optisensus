import { permissionLabel, type WorkbenchDetail, type ProjectSummary } from '../../../lib/workbench-model.ts'
import { cyProjectLink } from '../cy-start/cy-links.ts'
import { projectHref } from '../project-links.ts'
import { NewProject } from '../NewProject.tsx'
import { UpdatedTime } from './StudioEntries.tsx'
import { creationLinks } from './project-links.ts'
import styles from './project-links.module.css'
import layout from './studio-detail.module.css'

const actions = {
  ic: [['video', 'AI 视频创作', 'ic-video']],
  cy: [
    ['library', '素材库', 'library'],
    ['frame-jobs', '取帧任务', 'frame-jobs'],
    ['books', '图书工作室', 'book-studio'],
  ],
  jm: [],
} as const

function ProjectLinks({ detail, project }: { detail: WorkbenchDetail; project: ProjectSummary }) {
  const { workbench, workspace } = detail
  const projectId = project.id
  const canWrite = project.canWrite && detail.canWrite
  const primary = {
    ic: ['图片工作流', 'image-workflows'],
    cy: [canWrite ? '继续剪辑' : '查看剪辑', 'editor'],
    jm: ['口播任务', 'jm-narration'],
  } as const
  const [label, id] = primary[workbench]
  function accessibleName(label: string, action: string) {
    if (workbench !== 'jm') return undefined
    const access = canWrite ? action : '只读查看'
    return label + ' · ' + project.name + ' ' + access
  }
  const extra = creationLinks(workbench, workspace.id, projectId)
  const prefix = `/workbench/${workbench}/projects/${encodeURIComponent(projectId)}`
  const href = (tool: string) => `${prefix}/${tool}?workspaceId=${encodeURIComponent(workspace.id)}`
  return (
    <div className={styles.links}>
      <a
        className={styles.resume}
        aria-label={accessibleName(label, '打开制作台')}
        href={projectHref(workbench, workspace.id, projectId)}
        data-testid={'detail-' + id + '-link'}
      >
        {label}
      </a>
      {actions[workbench].map(([path, label, id]) => (
        <a
          key={path}
          href={path === 'frame-jobs' ? cyProjectLink(workspace.id, projectId, path) : href(path)}
          data-testid={'detail-' + id + '-link'}
        >
          {label}
        </a>
      ))}
      <a
        aria-label={accessibleName('创作工作流', '打开工作流')}
        href={href('workflows')}
        data-testid="detail-workflow-link"
      >
        创作工作流
      </a>
      {extra.length > 0 && (
        <details className={styles.more}>
          <summary>更多创作</summary>
          <div className={styles.options}>
            {extra.map(({ href, label }) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

function ProjectRows({ detail, projects }: { detail: WorkbenchDetail; projects: ProjectSummary[] }) {
  return (
    <ul className={styles.rows}>
      {projects.map((project) => {
        const canWrite = project.canWrite && detail.canWrite
        return (
          <li
            key={project.id}
            data-testid="detail-project-item"
            data-project-id={project.id}
            data-can-write={String(canWrite)}
          >
            <span className={styles.title}>{project.name}</span>
            <div className={styles.meta}>
              <UpdatedTime value={project.updatedAt} />
              <small>版本 {project.version}</small>
              <span data-testid="detail-project-permission" data-can-write={String(canWrite)}>
                {permissionLabel(canWrite)}
              </span>
            </div>
            <ProjectLinks detail={detail} project={project} />
          </li>
        )
      })}
    </ul>
  )
}

const titles = { jm: '项目管理', cy: '最近项目', ic: '图片工作流项目' }

export function StudioProjects({ detail, showCreate }: { detail: WorkbenchDetail; showCreate: boolean }) {
  const { workbench, projects, workspace } = detail
  const collapse = workbench === 'cy' && projects.length > 1
  return (
    <section className={styles.directory} aria-label="项目快捷入口">
      <div className={layout.heading}>
        <h2>
          {titles[workbench]} <small data-testid="detail-project-count">{projects.length} 个项目</small>
        </h2>
        {detail.canWrite && workbench !== 'ic' && (
          <a href={`/history-import?workspaceId=${encodeURIComponent(workspace.id)}&workbench=${workbench}`}>
            导入历史工程
          </a>
        )}
        {detail.canWrite && showCreate && (
          <NewProject workspaceId={workspace.id} workspaceName={workspace.name} workbench={workbench} />
        )}
      </div>
      {projects.length ? (
        <div data-testid="detail-project-list">
          <ProjectRows detail={detail} projects={collapse ? projects.slice(0, 1) : projects} />
          {collapse && (
            <details className={layout.disclosure}>
              <summary>其他项目（{projects.length - 1}）</summary>
              <ProjectRows detail={detail} projects={projects.slice(1)} />
            </details>
          )}
        </div>
      ) : (
        <p data-testid="detail-project-empty">
          {detail.canWrite ? '暂无项目，创建后将直接打开创作页。' : '暂无可查看的项目。'}
        </p>
      )}
    </section>
  )
}
