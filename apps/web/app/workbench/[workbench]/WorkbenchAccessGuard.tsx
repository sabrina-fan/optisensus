'use client'

import { AppShell, StateView, type ShellWorkspaceGroup, type StateAction } from '@optisensus/ui'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { PUBLIC_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { WorkbenchShell } from '../WorkbenchShell.tsx'

import { installAccessGuard, type AccessLoss } from '../../../lib/workbench-access-guard.ts'

type LossCopy = {
  kind: 'session-expired' | 'forbidden' | 'error'
  eyebrow: string
  title: string
  description: string
  action: string
  href?: string
}

const overviewAction: StateAction = {
  label: '返回工作空间总览',
  href: '/workbench',
  testId: 'workbench-access-overview',
}
const lossCopy: Record<AccessLoss, LossCopy> = {
  expired: {
    kind: 'session-expired',
    eyebrow: 'WORKBENCH · 会话失效',
    title: '登录已失效',
    description: '请重新登录后再查看工作台。',
    action: '重新登录',
    href: '/login',
  },
  denied: {
    kind: 'forbidden',
    eyebrow: 'WORKBENCH · 访问受限',
    title: '无权访问该工作台',
    description: '工作台权限已撤销，或当前账号无权访问。',
    action: '重新检查权限',
  },
  changed: {
    kind: 'forbidden',
    eyebrow: 'WORKBENCH · 会话切换',
    title: '登录账号已切换',
    description: '当前页面属于之前的账号，请按当前账号重新加载。',
    action: '按当前账号重新加载',
  },
  permissions: {
    kind: 'forbidden',
    eyebrow: 'WORKBENCH · 权限变化',
    title: '工作台权限已变更',
    description: '当前账号的角色或项目权限已发生变化，请重新加载后继续。',
    action: '重新加载工作台',
  },
  unavailable: {
    kind: 'error',
    eyebrow: 'WORKBENCH · 工作台详情',
    title: '工作台暂不可用',
    description: '暂时无法核对工作台权限，旧内容已隐藏。请稍后重试。',
    action: '重试',
  },
}

function reloadPage() {
  window.location.reload()
}

function StateForLoss({ reason }: { reason: AccessLoss }) {
  const actions = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    actions.current?.querySelector<HTMLElement>('button, a')?.focus()
  }, [])
  const copy = lossCopy[reason]
  const stateActions = useMemo<readonly StateAction[]>(() => {
    const primary: StateAction = copy.href
      ? {
          label: copy.action,
          href: copy.href,
          tone: 'primary' as const,
          testId: 'workbench-access-primary',
        }
      : {
          label: copy.action,
          onClick: reloadPage,
          tone: 'primary' as const,
          testId: 'workbench-access-primary',
        }
    return [primary, overviewAction]
  }, [copy])
  return (
    <AppShell brand={PUBLIC_BRAND} offlineCopy={SHELL_OFFLINE_COPY} testId="workbench-access-shell">
      <div className="state-page" ref={actions}>
        <StateView
          kind={copy.kind}
          testId={'workbench-access-' + reason}
          eyebrow={copy.eyebrow}
          title={copy.title}
          description={copy.description}
          actions={stateActions}
        />
      </div>
    </AppShell>
  )
}

export function WorkbenchAccessGuard({
  actor,
  detail,
  navigation,
  activeKey,
  children,
}: {
  actor: string
  detail: WorkbenchDetail
  navigation: readonly ShellWorkspaceGroup[]
  activeKey: string
  children: ReactNode
}) {
  const [loss, setLoss] = useState<AccessLoss | null>(null)
  useLayoutEffect(() => {
    const nativeFetch = window.fetch.bind(window)
    return installAccessGuard(nativeFetch, actor, detail, setLoss)
  }, [actor, detail])
  if (loss) return <StateForLoss reason={loss} />
  return (
    <WorkbenchShell navigation={navigation} activeKey={activeKey}>
      {children}
    </WorkbenchShell>
  )
}
