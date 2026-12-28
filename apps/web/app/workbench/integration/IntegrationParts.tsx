import type {
  AssetPanelData,
  TaskSummary,
  UsageSummary,
  VersionView,
} from '../../../lib/integration-types.ts'
import type { ProjectSummary, WorkbenchEntry, WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { IntegrationUsage } from './IntegrationUsage.tsx'

export type IntegrationUser = { id: string; name: string; email: string }

export type IntegrationSelection = {
  workspace: WorkspaceEntry
  workbench: WorkbenchEntry
  project: ProjectSummary
}

export type AssetViewState = {
  loading: boolean
  error: string
  data: AssetPanelData | undefined
}

export function IntegrationMeta({
  user,
  selection,
}: {
  user: IntegrationUser
  selection: IntegrationSelection
}) {
  const { workspace, workbench, project } = selection
  return (
    <dl className="meta integration-meta">
      <div>
        <dt>当前身份</dt>
        <dd data-testid="integration-identity" data-user-id={user.id}>
          {user.name}（{user.email}）
        </dd>
      </div>
      <div>
        <dt>工作空间</dt>
        <dd data-testid="integration-workspace" data-workspace-id={workspace.id}>
          {workspace.name} · <code>{workspace.id}</code>
        </dd>
      </div>
      <div>
        <dt>工作台</dt>
        <dd data-testid="integration-workbench" data-workbench={workbench.workbench}>
          {workbench.label} · <code>{workbench.workbench}</code>
        </dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid="integration-project" data-project-id={project.id}>
          {project.name} · <code>{project.id}</code>
        </dd>
      </div>
    </dl>
  )
}

function versionTestId(versionNumber: number): string {
  return `integration-version-v${versionNumber}`
}

function VersionCard({ version, current }: { version: VersionView; current: boolean }) {
  return (
    <article
      className={current ? 'integration-version integration-version--current' : 'integration-version'}
      data-testid={versionTestId(version.versionNumber)}
      data-version-id={version.versionId}
      data-version-number={version.versionNumber}
    >
      <div className="integration-version-head">
        <strong>v{version.versionNumber}</strong>
        <span>{version.fileName}</span>
        {current ? <span className="permission-badge">当前引用</span> : null}
      </div>
      <code className="integration-code">{version.versionId}</code>
      <p>sha256 · {version.sha256}</p>
      <p>
        {version.byteSize} 字节 · {version.contentType}
      </p>
    </article>
  )
}

function AssetDetailView({ detail }: { detail: NonNullable<AssetPanelData['detail']> }) {
  const { asset, versions, reference } = detail
  const currentId = reference?.versionId ?? asset.currentVersion?.versionId
  return (
    <div className="integration-asset" data-testid="integration-asset" data-asset-id={asset.id}>
      <div className="integration-asset-head">
        <div>
          <h3>{asset.name}</h3>
          <p className="lede">
            {asset.category} · {asset.purpose} · 状态 {asset.status}
          </p>
        </div>
        <span className="count-badge">{versions.length} 个版本</span>
      </div>
      <div className="integration-versions" data-testid="integration-versions">
        {versions.map((version) => (
          <VersionCard key={version.versionId} version={version} current={version.versionId === currentId} />
        ))}
      </div>
    </div>
  )
}

export function AssetSection({ state }: { state: AssetViewState }) {
  if (state.loading) {
    return (
      <section className="integration-section" data-testid="integration-asset-section">
        <p data-testid="integration-asset-loading">正在加载合成样片…</p>
      </section>
    )
  }
  if (state.error) {
    return (
      <section className="integration-section" data-testid="integration-asset-section">
        <p className="integration-error" data-testid="integration-asset-error" role="alert">
          {state.error}
        </p>
      </section>
    )
  }
  const detail = state.data?.detail
  if (!detail) {
    return (
      <section className="integration-section" data-testid="integration-asset-section">
        <p className="integration-empty" data-testid="integration-asset-empty">
          当前项目暂无合成样片。
        </p>
      </section>
    )
  }
  return (
    <section className="integration-section" data-testid="integration-asset-section">
      <div className="section-head">
        <div>
          <h2>合成样片 · 同名异版</h2>
          <p className="lede">同一资产保留两个不同内容哈希的合成版本，用于联调与回归核对。</p>
        </div>
      </div>
      <AssetDetailView detail={detail} />
    </section>
  )
}

function TaskButtons({
  busy,
  canCreate,
  canReconcile,
  onCreate,
  onReconcile,
}: {
  busy: boolean
  canCreate: boolean
  canReconcile: boolean
  onCreate: () => void
  onReconcile: () => void
}) {
  return (
    <div className="integration-actions">
      <button
        type="button"
        className="os-button"
        data-testid="integration-create-task"
        onClick={onCreate}
        disabled={busy || !canCreate}
      >
        创建联调任务
      </button>
      <button
        type="button"
        className="os-button"
        data-testid="integration-reconcile"
        onClick={onReconcile}
        disabled={busy || !canReconcile}
      >
        对账与结算
      </button>
      {busy ? <span className="integration-busy">处理中…</span> : null}
    </div>
  )
}

function displayText(value: string | null | undefined): string {
  return value === null || value === undefined || value.length === 0 ? '—' : value
}

function taskField(task: TaskSummary | undefined, key: keyof TaskSummary): string {
  if (!task) return ''
  const value = task[key]
  return typeof value === 'string' ? value : ''
}

function TaskFields({ task }: { task: TaskSummary }) {
  return (
    <dl className="meta compact integration-task-meta">
      <div>
        <dt>任务 ID</dt>
        <dd>
          <code data-testid="integration-task-id">{task.id}</code>
        </dd>
      </div>
      <div>
        <dt>任务状态</dt>
        <dd data-testid="integration-task-status" data-status={task.status}>
          {task.status}
        </dd>
      </div>
      <div>
        <dt>执行 ID</dt>
        <dd>
          <code data-testid="integration-execution-id">{displayText(task.executionId)}</code>
        </dd>
      </div>
      <div>
        <dt>用量 ID</dt>
        <dd>
          <code data-testid="integration-usage-id">{displayText(task.usageId)}</code>
        </dd>
      </div>
      <div>
        <dt>进度</dt>
        <dd data-testid="integration-progress">{`${task.progress}%`}</dd>
      </div>
    </dl>
  )
}

function TaskPlaceholder() {
  return (
    <dl className="meta compact integration-task-meta">
      <div>
        <dt>任务 ID</dt>
        <dd>
          <code data-testid="integration-task-id">—</code>
        </dd>
      </div>
      <div>
        <dt>任务状态</dt>
        <dd data-testid="integration-task-status" data-status="">
          未创建
        </dd>
      </div>
      <div>
        <dt>执行 ID</dt>
        <dd>
          <code data-testid="integration-execution-id">—</code>
        </dd>
      </div>
      <div>
        <dt>用量 ID</dt>
        <dd>
          <code data-testid="integration-usage-id">—</code>
        </dd>
      </div>
      <div>
        <dt>进度</dt>
        <dd data-testid="integration-progress">—</dd>
      </div>
    </dl>
  )
}

function TaskMeta({ task }: { task: TaskSummary | undefined }) {
  return task ? <TaskFields task={task} /> : <TaskPlaceholder />
}

function ledgerCountOf(usage: UsageSummary | undefined): number {
  return usage ? usage.counts.ledgerEntries : 0
}

function TaskPanelLayout({
  task,
  usage,
  busy,
  error,
}: {
  task: TaskSummary | undefined
  usage: UsageSummary | undefined
  busy: boolean
  error: string
}) {
  return (
    <div
      className="integration-result"
      data-testid="integration-result"
      data-busy={busy ? 'true' : 'false'}
      data-status={taskField(task, 'status')}
      data-ledger-count={String(ledgerCountOf(usage))}
      data-usage-id={taskField(task, 'usageId')}
      data-task-id={taskField(task, 'id')}
      data-execution-id={taskField(task, 'executionId')}
    >
      <TaskMeta task={task} />
      <p className="integration-ledger-count">
        账本条数：
        <strong data-testid="integration-ledger-count">{ledgerCountOf(usage)}</strong>
      </p>
      {error ? (
        <p className="integration-error" data-testid="integration-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function TaskPanel({
  children,
  task,
  usage,
  busy,
  error,
  canCreate,
  onCreate,
  onReconcile,
}: {
  children: React.ReactNode
  task: TaskSummary | undefined
  usage: UsageSummary | undefined
  busy: boolean
  error: string
  canCreate: boolean
  onCreate: () => void
  onReconcile: () => void
}) {
  return (
    <section className="integration-section" data-testid="integration-task-section">
      <div className="section-head">
        <div>
          <h2>合成任务与对账</h2>
          <p className="lede">仅调用本机业务 API 与本机模拟供应商，不连接真实模型或付费任务。</p>
        </div>
      </div>
      <TaskButtons
        busy={busy}
        canCreate={canCreate}
        canReconcile={task !== undefined}
        onCreate={onCreate}
        onReconcile={onReconcile}
      />
      <TaskPanelLayout task={task} usage={usage} busy={busy} error={error} />
      {children}
      <IntegrationUsage usage={usage} />
    </section>
  )
}
