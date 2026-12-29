import { useRef, useState } from 'react'
import type { AssetPanelData, TaskSummary, UsageSummary } from '../../../lib/integration-types.ts'
import type { IntegrationSelection, IntegrationUser } from './integration-selection.ts'
import { RawUsage } from './IntegrationUsage.tsx'
import styles from './integration.module.css'

type Props = {
  user: IntegrationUser
  selection: IntegrationSelection
  detail: AssetPanelData['detail']
  task: TaskSummary | undefined
  usage: UsageSummary | undefined
}

function IntegrationMeta({ user, selection }: { user: IntegrationUser; selection: IntegrationSelection }) {
  const { workspace, workbench, project } = selection
  return (
    <dl className={styles.meta}>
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

function displayText(value: string | null | undefined): string {
  return value === null || value === undefined || value.length === 0 ? '—' : value
}

function TaskIdentifiers({ task }: { task: TaskSummary | undefined }) {
  return (
    <dl className={styles.meta}>
      <div>
        <dt>任务状态</dt>
        <dd>{displayText(task?.status)}</dd>
      </div>
      <div>
        <dt>任务 ID</dt>
        <dd>
          <code data-testid="integration-task-id">{displayText(task?.id)}</code>
        </dd>
      </div>
      <div>
        <dt>执行 ID</dt>
        <dd>
          <code data-testid="integration-execution-id">{displayText(task?.executionId)}</code>
        </dd>
      </div>
      <div>
        <dt>用量 ID</dt>
        <dd>
          <code data-testid="integration-usage-id">{displayText(task?.usageId)}</code>
        </dd>
      </div>
    </dl>
  )
}

function VersionDetails({ detail }: { detail: NonNullable<Props['detail']> }) {
  const { asset, versions } = detail
  return (
    <section>
      <h3>
        {asset.name} · {versions.length} 个版本
      </h3>
      <p>
        {asset.id} · {asset.category} · {asset.purpose} · {asset.status}
      </p>
      {versions.map((version) => (
        <div key={version.versionId}>
          <h4>
            v{version.versionNumber} · {version.fileName}
          </h4>
          <p>
            {version.versionId} · {version.byteSize} 字节 · {version.contentType}
          </p>
          <p>
            SHA256 · <code>{version.sha256}</code>
          </p>
        </div>
      ))}
    </section>
  )
}

function technicalText(content: HTMLElement) {
  const fields = content.querySelectorAll('h3,h4,p,dl > div,li,div[data-unit] > strong,details > strong')
  return Array.from(fields, (field) =>
    field.matches('li,dl > div')
      ? Array.from(field.children, (item) => item.textContent).join(' ')
      : field.textContent,
  ).join('\n')
}

export function TechnicalDetails({ user, selection, detail, task, usage }: Props) {
  const [open, setOpen] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const [feedback, setFeedback] = useState('')
  async function copy() {
    if (!content.current) return
    try {
      await navigator.clipboard.writeText(technicalText(content.current))
      setFeedback('已复制技术详情')
    } catch {
      setFeedback('无法访问剪贴板，请选中下方内容手动复制。')
    }
  }
  return (
    <details
      className={styles.technical}
      onToggle={(event) => {
        setOpen(event.currentTarget.open)
        setFeedback('')
      }}
    >
      <summary>技术详情</summary>
      <button type="button" className="os-button" onClick={() => void copy()}>
        复制技术详情
      </button>
      <span role="status">{feedback}</span>
      <div ref={content}>
        <h3>身份与任务</h3>
        <p>用户 ID · {user.id}</p>
        <IntegrationMeta user={user} selection={selection} />
        {open && <TaskIdentifiers task={task} />}
        {open && detail && <VersionDetails detail={detail} />}
        {usage && <RawUsage usage={usage} open={open} />}
      </div>
    </details>
  )
}
