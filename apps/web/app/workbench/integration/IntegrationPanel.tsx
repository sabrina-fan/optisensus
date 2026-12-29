'use client'

import styles from './integration.module.css'

import { TechnicalDetails } from './TechnicalDetails.tsx'
import { SettlementCheck } from './SettlementCheck.tsx'
import { useRouter } from 'next/navigation.js'
import { useEffect, useState } from 'react'
import {
  createTask,
  loadAssetPanel,
  loadUsageSummary,
  reconcileTask,
} from '../../../lib/integration-client.ts'
import type {
  AssetPanelData,
  CallResult,
  IntegrationScope,
  TaskSummary,
  UsageSummary,
  VersionView,
} from '../../../lib/integration-types.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import type { ProjectSummary, WorkbenchEntry, WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { WorkspaceLayout } from '../layouts/WorkspaceLayout.tsx'
import { WorkbenchShell } from '../WorkbenchShell.tsx'
import {
  AssetSection,
  TaskPanel,
  type AssetViewState,
  type IntegrationSelection,
  type IntegrationUser,
} from './IntegrationParts.tsx'

export type InitialSelection = {
  workspaceId?: string
  workbench?: string
  projectId?: string
}

type Router = ReturnType<typeof useRouter>

type TaskFlowContext = {
  scope: IntegrationScope
  router: Router
  setBusy: (value: boolean) => void
  setError: (value: string) => void
  previousId: string | undefined
  setUsageError: (value: string) => void
  setTask: (value: TaskSummary) => void
  setUsage: (value: UsageSummary | undefined) => void
}

function pickWorkspace(workspaces: WorkspaceEntry[], id: string | undefined): WorkspaceEntry | undefined {
  const candidates = workspaces.filter((workspace) => workspace.workbenches.length > 0)
  return id === undefined ? candidates[0] : candidates.find((workspace) => workspace.id === id)
}

function pickWorkbench(workspace: WorkspaceEntry, value: string | undefined): WorkbenchEntry | undefined {
  return value === undefined
    ? workspace.workbenches[0]
    : workspace.workbenches.find((entry) => entry.workbench === value)
}

function pickProject(workbench: WorkbenchEntry, id: string | undefined): ProjectSummary | undefined {
  return id === undefined ? workbench.projects[0] : workbench.projects.find((project) => project.id === id)
}

function resolveSelection(
  workspaces: WorkspaceEntry[],
  initial: InitialSelection,
): IntegrationSelection | undefined {
  const workspace = pickWorkspace(workspaces, initial.workspaceId)
  if (!workspace) return undefined
  const workbench = pickWorkbench(workspace, initial.workbench)
  if (!workbench) return undefined
  const project = pickProject(workbench, initial.projectId)
  return project ? { workspace, workbench, project } : undefined
}

function scopeOf(selection: IntegrationSelection): IntegrationScope {
  return {
    workspaceId: selection.workspace.id,
    workbench: selection.workbench.workbench,
    projectId: selection.project.id,
  }
}

function latestVersion(detail: AssetPanelData['detail']): VersionView | undefined {
  return detail?.versions.at(-1)
}

async function createThenReconcile(
  scope: IntegrationScope,
  detail: AssetPanelData['detail'],
): Promise<CallResult<TaskSummary>> {
  const version = latestVersion(detail)
  if (!detail || !version) return { kind: 'error', message: '缺少可用的合成样片版本' }
  const created = await createTask(scope, detail.asset.id, version)
  if (created.kind !== 'data') return created
  return reconcileTask(scope, created.data.id)
}

async function runTaskFlow(
  context: TaskFlowContext,
  flow: () => Promise<CallResult<TaskSummary>>,
): Promise<void> {
  context.setBusy(true)
  context.setError('')
  try {
    const result = await flow()
    if (result.kind === 'redirect') {
      context.router.replace(result.to)
      return
    }
    if (result.kind === 'error') {
      context.setError(result.message)
      return
    }
    context.setTask(result.data)
    if (context.previousId !== result.data.id) context.setUsage(undefined)
    context.setUsageError('')
    const usage = await loadUsageSummary(context.scope, result.data.id)
    if (usage.kind === 'redirect') {
      context.router.replace(usage.to)
      return
    }
    if (usage.kind === 'error') {
      context.setUsageError(usage.message)
      return
    }
    context.setUsage(usage.data)
  } finally {
    context.setBusy(false)
  }
}

function useAssetState(selection: IntegrationSelection, router: Router): AssetViewState {
  const [state, setState] = useState<AssetViewState>({
    loading: true,
    error: '',
    data: undefined,
  })
  const workspaceId = selection.workspace.id
  const workbenchKey = selection.workbench.workbench
  const projectId = selection.project.id
  useEffect(() => {
    let cancelled = false
    setState({ loading: true, error: '', data: undefined })
    void loadAssetPanel({ workspaceId, workbench: workbenchKey, projectId }).then((result) => {
      if (cancelled) return
      if (result.kind === 'redirect') {
        router.replace(result.to)
        return
      }
      if (result.kind === 'error') {
        setState({ loading: false, error: result.message, data: undefined })
        return
      }
      setState({ loading: false, error: '', data: result.data })
    })
    return () => {
      cancelled = true
    }
  }, [workspaceId, workbenchKey, projectId, router])
  return state
}

function useTaskFlow(selection: IntegrationSelection, detail: AssetPanelData['detail'], router: Router) {
  const [task, setTask] = useState<TaskSummary | undefined>(undefined)
  const [usage, setUsage] = useState<UsageSummary | undefined>(undefined)
  const [usageError, setUsageError] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (flow: (scope: IntegrationScope) => Promise<CallResult<TaskSummary>>) => {
    if (busy) return
    const scope = scopeOf(selection)
    const context: TaskFlowContext = {
      scope,
      router,
      setBusy,
      setError,
      setTask,
      setUsage,
      previousId: task?.id,
      setUsageError,
    }
    void runTaskFlow(context, () => flow(scope))
  }
  const onCreate = () => {
    if (!detail) {
      setError('缺少可用的合成样片版本')
      return
    }
    run((scope) => createThenReconcile(scope, detail))
  }
  const onReconcile = () => {
    if (!task) return
    run((scope) => reconcileTask(scope, task.id))
  }
  return { task, usage, setUsage, usageError, setUsageError, busy, error, onCreate, onReconcile }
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
  const assetState = useAssetState(selection, router)
  const flow = useTaskFlow(selection, assetState.data?.detail, router)
  return (
    <>
      <div className={styles.context}>
        <span>
          {user.name} · {selection.project.name}
        </span>
        <AssetSection state={assetState} />
      </div>
      <TaskPanel
        task={flow.task}
        usage={flow.usage}
        busy={flow.busy}
        error={flow.error || flow.usageError}
        canCreate={assetState.data?.detail !== undefined}
        onCreate={flow.onCreate}
        onReconcile={flow.onReconcile}
      >
        {!flow.busy &&
          flow.task?.status === 'succeeded' &&
          (!flow.usage || flow.usage.reservations.some((item) => item.status === 'reserved')) && (
            <SettlementCheck
              key={flow.task.id}
              scope={scopeOf(selection)}
              taskId={flow.task.id}
              onUsage={flow.setUsage}
              initialError={flow.usageError}
              onError={flow.setUsageError}
            />
          )}
      </TaskPanel>
      <TechnicalDetails
        user={user}
        selection={selection}
        detail={assetState.data?.detail}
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
                key={JSON.stringify([user.id, scopeOf(selection)])}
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
