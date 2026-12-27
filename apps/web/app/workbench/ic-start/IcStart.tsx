import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'

export function IcStart({ detail, href }: { detail: WorkbenchDetail; href: string }) {
  if (detail.workbench !== 'ic') return null
  return (
    <a className="os-button os-button--primary" data-testid="ic-start" href={href}>
      {detail.canWrite ? '打开画布项目' : '查看画布项目'}
    </a>
  )
}
