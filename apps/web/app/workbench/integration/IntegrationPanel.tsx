'use client'

import { StateView, type StateAction } from '@optisensus/ui'
import { useRouter } from 'next/navigation.js'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { AssetPanelData, TaskSummary, UsageSummary } from '../../../lib/integration-types.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import type { WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { WorkspaceLayout } from '../layouts/WorkspaceLayout.tsx'
import { WorkbenchShell } from '../WorkbenchShell.tsx'
import type { IntegrationFailure } from '../../../lib/integration-failure.ts'
import {
  resolveSelection,
  type InitialSelection,
  type IntegrationSelection,
  type IntegrationUser,
} from './integration-selection.ts'
import { AssetSection, TaskPanel } from './IntegrationParts.tsx'
import { SettlementCheck } from './SettlementCheck.tsx'
import { TechnicalDetails } from './TechnicalDetails.tsx'
import { useAssetState, type AssetViewState } from './useIntegrationAssets.ts'
import { useTaskFlow } from './useIntegrationTaskFlow.ts'
import styles from './integration.module.css'

function forbiddenError(state: AssetViewState): IntegrationFailure | undefined {
  if (state.kind !== 'error' || state.error.kind !== 'forbidden') return undefined
  return state.error
}

function useAccessBlock(state: AssetViewState, flow: ReturnType<typeof useTaskFlow>) {
  const assetBlocked = forbiddenError(state)
  const flowBlocked = flow.blocked
  const blockAccess = flow.blockAccess
  useEffect(() => {
    if (assetBlocked && !flowBlocked) blockAccess(assetBlocked)
  }, [assetBlocked, blockAccess, flowBlocked])
  const blocked = flowBlocked ?? assetBlocked
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (blocked) panelRef.current?.focus({ preventScroll: true })
  }, [blocked])
  return { blocked, panelRef }
}

function BlockedPanel({
  blocked,
  onRetry,
  panelRef,
}: {
  blocked: IntegrationFailure
  onRetry: () => void
  panelRef: RefObject<HTMLDivElement | null>
}) {
  const actions = [
    { label: '重试', onClick: onRetry, tone: 'primary', testId: 'integration-retry' },
    { label: '返回工作台', href: '/workbench', testId: 'back-to-workbench' },
  ] satisfies readonly StateAction[]
  return (
    <div
      ref={panelRef}
      className={styles.unavailable}
      data-testid="integration-blocked"
      data-error-kind={blocked.kind}
      role="alert"
      tabIndex={-1}
    >
      <StateView
        kind={blocked.kind === 'forbidden' ? 'forbidden' : 'error'}
        eyebrow="INTEGRATION · 联调入口"
        title="无法访问联调资源"
        description={blocked.message}
        actions={actions}
      />
    </div>
  )
}

function assetDetail(state: AssetViewState): AssetPanelData['detail'] {
  return state.kind === 'data' ? state.data.detail : undefined
}

function taskPermissions(
  selection: IntegrationSelection,
  state: AssetViewState,
  task: TaskSummary | undefined,
) {
  const writable = selection.workbench.canWrite && selection.project.canWrite
  const detail = assetDetail(state)
  return {
    detail,
    canCreate: writable && detail?.asset.canWrite === true,
    canReconcile: writable && task !== undefined,
  }
}

function settlementTaskFor(
  busy: boolean,
  task: TaskSummary | undefined,
  usage: UsageSummary | undefined,
): TaskSummary | undefined {
  if (busy || !task || task.status !== 'succeeded') return undefined
  const pending = usage === undefined || usage.reservations.some((item) => item.status === 'reserved')
  return pending ? task : undefined
}

function IntegrationHeader({ ready }: { ready: boolean }) {
  return (
    <header className={styles.head}>
      <h1>本地合成联调入口</h1>
      <span>{ready ? '本机模拟 · 不计费' : '待准备'}</span>
    </header>
  )
}

function IntegrationBody({ selection, user }: { selection: IntegrationSelection; user: IntegrationUser }) {
  const router = useRouter()
  const flow = useTaskFlow(selection, router)
  const asset = useAssetState(selection, router)
  const [focusRecoveredAsset, setFocusRecoveredAsset] = useState(false)
  const { blocked, panelRef } = useAccessBlock(asset.state, flow)

  function retryBlocked() {
    setFocusRecoveredAsset(true)
    flow.clearBlocked()
    asset.retry()
  }

  if (blocked) return <BlockedPanel blocked={blocked} onRetry={retryBlocked} panelRef={panelRef} />

  const permissions = taskPermissions(selection, asset.state, flow.task)
  const settlementTask = settlementTaskFor(flow.busy, flow.task, flow.usage)
  return (
    <>
      <div className={styles.context}>
        <span>
          {user.name} · {selection.project.name}
        </span>
        <AssetSection state={asset.state} onRetry={asset.retry} focusOnReady={focusRecoveredAsset} />
      </div>
      <TaskPanel
        task={flow.task}
        usage={flow.usage}
        busy={flow.busy}
        error={flow.error ?? flow.usageError}
        canCreate={permissions.canCreate}
        canReconcile={permissions.canReconcile}
        onCreate={() => flow.onCreate(permissions.detail)}
        onReconcile={flow.onReconcile}
      >
        {settlementTask ? (
          <SettlementCheck
            key={settlementTask.id}
            scope={flow.scope}
            taskId={settlementTask.id}
            onUsage={flow.applyUsage}
            initialError={flow.usageError !== undefined}
            onError={flow.applyUsageError}
            onForbidden={flow.blockAccess}
            onRedirect={flow.handleRedirect}
          />
        ) : null}
      </TaskPanel>
      <TechnicalDetails
        user={user}
        selection={selection}
        detail={permissions.detail}
        task={flow.task}
        usage={flow.usage}
      />
    </>
  )
}

export function IntegrationPanel({
  user,
  workspaces,
  initial,
}: {
  user: IntegrationUser
  workspaces: WorkspaceEntry[]
  initial: InitialSelection
}) {
  const selection = resolveSelection(workspaces, initial)
  const navigation = buildShellNavigation(workspaces)
  const activeKey = selection
    ? workbenchNavigationKey(selection.workspace.id, selection.workbench.workbench)
    : 'integration'
  return (
    <WorkbenchShell
      navigation={navigation}
      activeKey={activeKey}
      user={{ name: user.name, email: user.email }}
    >
      <div className={styles.page} data-testid="integration-page" data-state={selection ? 'ready' : 'empty'}>
        <WorkspaceLayout
          variant="management"
          label="联调任务与结算"
          toolbar={<IntegrationHeader ready={selection !== undefined} />}
        >
          <div className={styles.body}>
            {selection ? (
              <IntegrationBody
                key={JSON.stringify([
                  user.id,
                  selection.workspace.id,
                  selection.workbench.workbench,
                  selection.project.id,
                ])}
                selection={selection}
                user={user}
              />
            ) : (
              <p className={styles.empty} data-testid="integration-empty">
                {Object.keys(initial).length
                  ? '无法打开指定的工作空间、工作台或项目。'
                  : '当前账号暂无可用工作空间、工作台或项目。'}{' '}
                <a className="os-button os-button--secondary" href="/workbench">
                  返回工作台
                </a>
              </p>
            )}
          </div>
        </WorkspaceLayout>
      </div>
    </WorkbenchShell>
  )
}
