'use client'

import { AppShell, StateView } from '@optisensus/ui'
import { useState } from 'react'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../../../lib/shell-config.ts'

type RecoveryProps = {
  testId: string
  eyebrow: string
  title: string
  message: string
}

export function ProjectUnavailable({ testId, eyebrow, title, message }: RecoveryProps) {
  const [loading, setLoading] = useState(false)
  function retry() {
    setLoading(true)
    window.location.reload()
  }
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId={testId + '-shell'}>
      <div className="state-page">
        <StateView
          kind="error"
          testId={testId}
          eyebrow={eyebrow}
          title={title}
          description={message}
          actions={[
            {
              label: '重新加载',
              onClick: retry,
              tone: 'primary',
              testId: 'project-retry',
              busy: loading,
              busyLabel: '正在加载…',
            },
            { label: '返回工作空间总览', href: '/workbench', testId: 'back-to-overview' },
          ]}
        />
      </div>
    </AppShell>
  )
}
