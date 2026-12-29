import { AppShell, StateView } from '@optisensus/ui'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../../lib/shell-config.ts'

export default function HypitNotFound() {
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="hypit-not-found-shell">
      <div className="state-page">
        <StateView
          kind="empty"
          testId="hypit-not-found"
          eyebrow="IC · Hypit"
          title="无法打开视频复刻项目"
          description="请返回工作空间总览，重新选择可访问的项目。"
          actions={[{ label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' }]}
        />
      </div>
    </AppShell>
  )
}
