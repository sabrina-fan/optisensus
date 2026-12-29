import { permissionLabel, type WorkbenchDetail } from '../../../../../../lib/workbench-model.ts'
import { CyProjectNav } from '../../../../cy-start/CyProjectNav.tsx'
import styles from './reference.module.css'
import entry from '../../../../cy-start/entry.module.css'

type Props = {
  detail: WorkbenchDetail
  project: { id: string; name: string; canWrite: boolean }
  current: 'edit-approvals' | 'reference-proposals'
}

export function ReviewHeader({ detail, project, current }: Props) {
  const approval = current === 'edit-approvals'
  const prefix = approval ? 'edit-approvals' : 'reference'
  const workspace = detail.workspace
  const query = new URLSearchParams({ workspaceId: workspace.id })
  return (
    <header className={entry.header + ' ' + styles.reviewBar}>
      <a className={entry.back} href={'/workbench/cy?' + query} data-testid="back-to-workbench">
        ← 工作台
      </a>
      <div className={entry.title}>
        <small>
          <span data-testid={prefix + '-workspace-name'}>{workspace.name}</span>
        </small>
        <h1>
          {approval ? '截图与样片审批' : '参考片研究'}
          <span data-testid={prefix + '-project-name'}>{project.name}</span>
        </h1>
      </div>
      <span className={entry.access} data-testid={prefix + '-permission'} data-can-write={project.canWrite}>
        {permissionLabel(project.canWrite)}
      </span>
      <div className={entry.actions}>
        {approval ? (
          <a
            data-testid="edit-history-link"
            href={'/workbench/cy/projects/' + encodeURIComponent(project.id) + '/history?' + query}
          >
            版本历史与回收
          </a>
        ) : (
          <>
            <a href="#reference-interval">区间取帧</a>
            <a href="#proposals">提案</a>
          </>
        )}
        <button type="button" popoverTarget="cy-review-tools">
          项目导航 ⌄
        </button>
        <div className={entry.menu} id="cy-review-tools" popover="auto">
          <CyProjectNav workspaceId={workspace.id} projectId={project.id} current={current} />
        </div>
      </div>
    </header>
  )
}
