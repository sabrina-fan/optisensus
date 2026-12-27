import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'

export function IcStart({ detail }: { detail: WorkbenchDetail }) {
  if (detail.workbench !== 'ic') return null
  return (
    <a
      className="os-button os-button--primary"
      data-testid="ic-start"
      href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(detail.workspace.id)}
    >
      {detail.canWrite ? '进入画布创作' : '查看画布'}
    </a>
  )
}
