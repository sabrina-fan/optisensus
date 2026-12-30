import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { TaskSummary, UsageSummary } from '../../../lib/integration-types.ts'
import type { IntegrationFailure } from '../../../lib/integration-failure.ts'
import type { AssetViewData, AssetViewState } from './useIntegrationAssets.ts'
import { IntegrationUsage } from './IntegrationUsage.tsx'
import styles from './integration.module.css'

function AssetDetailView({ detail }: { detail: AssetViewData['detail'] }) {
  const { asset, versions, reference } = detail
  const currentId = reference?.versionId ?? asset.currentVersion?.versionId
  return (
    <div data-testid="integration-asset" data-asset-id={asset.id}>
      <div className={styles.versions} data-testid="integration-versions">
        {versions.map((version) => (
          <details
            key={version.versionId}
            data-testid={'integration-version-v' + version.versionNumber}
            data-version-id={version.versionId}
            data-version-number={version.versionNumber}
          >
            <summary>
              {asset.name} v{version.versionNumber}
              {version.versionId === currentId ? '（当前引用）' : ' '}
            </summary>
            <code>{version.sha256}</code>
          </details>
        ))}
      </div>
    </div>
  )
}

function useAssetFocus(
  focusOnReady: boolean,
  kind: AssetViewState['kind'],
  sectionRef: RefObject<HTMLElement | null>,
  retryRef: RefObject<HTMLButtonElement | null>,
) {
  const focusWhenReady = useRef(focusOnReady)

  useEffect(() => {
    if (focusOnReady) focusWhenReady.current = true
  }, [focusOnReady])

  useEffect(() => {
    if (!focusWhenReady.current || kind === 'loading') return
    focusWhenReady.current = false
    if (kind === 'error') retryRef.current?.focus()
    else sectionRef.current?.focus({ preventScroll: true })
  }, [kind, retryRef, sectionRef])

  return useCallback(() => {
    focusWhenReady.current = true
  }, [])
}

function AssetErrorView({
  error,
  onRetry,
  retryRef,
}: {
  error: IntegrationFailure
  onRetry: () => void
  retryRef: RefObject<HTMLButtonElement | null>
}) {
  return (
    <>
      <p
        className={styles.error}
        data-testid="integration-asset-error"
        data-error-kind={error.kind}
        role="alert"
      >
        {error.message}
      </p>
      <div className={styles.actions}>
        <button
          ref={retryRef}
          type="button"
          className="os-button os-button--primary"
          data-testid="integration-asset-retry"
          onClick={onRetry}
        >
          重试读取
        </button>
        <a className="os-button os-button--secondary" data-testid="integration-asset-back" href="/workbench">
          返回工作台
        </a>
      </div>
    </>
  )
}

function assetContent(
  state: AssetViewState,
  retry: () => void,
  retryRef: RefObject<HTMLButtonElement | null>,
) {
  if (state.kind === 'loading') {
    return (
      <p data-testid="integration-asset-loading" role="status">
        正在加载合成样片…
      </p>
    )
  }
  if (state.kind === 'error') {
    return <AssetErrorView error={state.error} onRetry={retry} retryRef={retryRef} />
  }
  if (state.kind === 'empty') {
    return (
      <p className={styles.empty} data-testid="integration-asset-empty">
        当前项目暂无合成样片。
      </p>
    )
  }
  return <AssetDetailView detail={state.data.detail} />
}

export function AssetSection({
  state,
  onRetry,
  focusOnReady = false,
}: {
  state: AssetViewState
  onRetry: () => void
  focusOnReady?: boolean
}) {
  const sectionRef = useRef<HTMLElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const prepareRetry = useAssetFocus(focusOnReady, state.kind, sectionRef, retryRef)

  function retry() {
    prepareRetry()
    onRetry()
  }

  return (
    <section ref={sectionRef} tabIndex={-1} data-testid="integration-asset-section" aria-label="合成样片">
      {assetContent(state, retry, retryRef)}
    </section>
  )
}

function focusWasLost(
  active: Element | null,
  create: HTMLButtonElement | null,
  reconcile: HTMLButtonElement | null,
) {
  return active === null || active === document.body || active === create || active === reconcile
}

function nextTaskFocus(
  activeRef: RefObject<'create' | 'reconcile' | null>,
  canReconcile: boolean,
  createRef: RefObject<HTMLButtonElement | null>,
  reconcileRef: RefObject<HTMLButtonElement | null>,
) {
  const reconcile = activeRef.current === 'reconcile' || (activeRef.current === 'create' && canReconcile)
  return reconcile ? reconcileRef.current : createRef.current
}

function useTaskFocus(
  busy: boolean,
  canReconcile: boolean,
  activeRef: RefObject<'create' | 'reconcile' | null>,
  createRef: RefObject<HTMLButtonElement | null>,
  reconcileRef: RefObject<HTMLButtonElement | null>,
) {
  const wasBusy = useRef(false)
  useEffect(() => {
    if (wasBusy.current && !busy) {
      const active = document.activeElement
      if (focusWasLost(active, createRef.current, reconcileRef.current))
        nextTaskFocus(activeRef, canReconcile, createRef, reconcileRef)?.focus({ preventScroll: true })
    }
    wasBusy.current = busy
  }, [activeRef, busy, canReconcile, createRef, reconcileRef])
}

type TaskButtonsProps = {
  busy: boolean
  canCreate: boolean
  canReconcile: boolean
  onCreate: () => void
  onReconcile: () => void
}

function TaskButtons({ busy, canCreate, canReconcile, onCreate, onReconcile }: TaskButtonsProps) {
  const createRef = useRef<HTMLButtonElement>(null)
  const reconcileRef = useRef<HTMLButtonElement>(null)
  const activeRef = useRef<'create' | 'reconcile' | null>(null)
  useTaskFocus(busy, canReconcile, activeRef, createRef, reconcileRef)

  function startCreate() {
    activeRef.current = 'create'
    onCreate()
  }

  function startReconcile() {
    activeRef.current = 'reconcile'
    onReconcile()
  }

  return (
    <div className={styles.actions}>
      <button
        ref={createRef}
        type="button"
        className={canReconcile ? 'os-button' : 'os-button os-button--primary'}
        data-testid="integration-create-task"
        onClick={startCreate}
        disabled={busy || !canCreate}
      >
        创建联调任务
      </button>
      <button
        ref={reconcileRef}
        type="button"
        className={canReconcile ? 'os-button os-button--primary' : 'os-button'}
        data-testid="integration-reconcile"
        onClick={startReconcile}
        disabled={busy || !canReconcile}
      >
        对账与结算
      </button>
      {busy ? (
        <span className={styles.busy} role="status">
          处理中…
        </span>
      ) : null}
    </div>
  )
}

function taskField(task: TaskSummary | undefined, key: keyof TaskSummary): string {
  if (!task) return ''
  const value = task[key]
  return typeof value === 'string' ? value : ''
}

function ledgerCountOf(usage: UsageSummary | undefined): number {
  return usage ? usage.counts.ledgerEntries : 0
}

const taskLabels = new Map([
  ['accepted', '已受理'],
  ['running', '运行中'],
  ['queued', '排队中'],
  ['succeeded', '已成功'],
  ['failed', '失败'],
  ['canceled', '已取消'],
  ['cancelled', '已取消'],
])

function TaskPanelLayout({
  task,
  usage,
  busy,
  error,
}: {
  task: TaskSummary | undefined
  usage: UsageSummary | undefined
  busy: boolean
  error: IntegrationFailure | undefined
}) {
  return (
    <div
      className={styles.result}
      data-testid="integration-result"
      data-busy={busy ? 'true' : 'false'}
      data-status={taskField(task, 'status')}
      data-ledger-count={String(ledgerCountOf(usage))}
      data-usage-id={taskField(task, 'usageId')}
      data-task-id={taskField(task, 'id')}
      data-execution-id={taskField(task, 'executionId')}
    >
      <strong data-testid="integration-task-status" data-status={task?.status ?? ''}>
        {task ? (taskLabels.get(task.status) ?? task.status) : '未创建'}
      </strong>
      <span data-testid="integration-progress">{task ? `${task.progress}%` : '—'}</span>
      {error ? (
        <p className={styles.error} data-testid="integration-error" data-error-kind={error.kind} role="alert">
          {error.message}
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
  canReconcile,
  onCreate,
  onReconcile,
}: {
  children: ReactNode
  task: TaskSummary | undefined
  usage: UsageSummary | undefined
  busy: boolean
  error: IntegrationFailure | undefined
  canCreate: boolean
  canReconcile: boolean
  onCreate: () => void
  onReconcile: () => void
}) {
  return (
    <section className={styles.task} data-testid="integration-task-section">
      <div className={styles.current}>
        <h2>合成任务与对账</h2>
        <TaskPanelLayout task={task} usage={usage} busy={busy} error={error} />
      </div>
      <TaskButtons
        busy={busy}
        canCreate={canCreate}
        canReconcile={canReconcile}
        onCreate={onCreate}
        onReconcile={onReconcile}
      />
      {children}
      <IntegrationUsage usage={usage} />
    </section>
  )
}
