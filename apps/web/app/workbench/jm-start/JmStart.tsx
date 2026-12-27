import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import styles from './start.module.css'

export function JmStart({ detail }: { detail: WorkbenchDetail }) {
  if (detail.workbench !== 'jm') return null
  const workspace = encodeURIComponent(detail.workspace.id)
  return (
    <section className={styles.start} aria-label="即梦制作入口">
      <header>
        <small>DREAM · STUDIO</small>
        <h2>口播与场景带看</h2>
        <p>选择项目，打开任务侧栏和分镜编辑区。</p>
      </header>
      {detail.projects.length === 0 ? (
        <p role="status">
          {detail.canWrite ? '请先创建项目，再新建口播任务。' : '当前工作空间暂无可查看的项目。'}
        </p>
      ) : (
        <ul>
          {detail.projects.map((project) => (
            <li key={project.id}>
              <a
                data-testid="jm-start-project"
                href={`/workbench/jm/projects/${encodeURIComponent(project.id)}/narration?workspaceId=${workspace}`}
              >
                <strong>{project.name}</strong>
                <span>{project.canWrite && detail.canWrite ? '打开制作台' : '只读查看'} →</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
