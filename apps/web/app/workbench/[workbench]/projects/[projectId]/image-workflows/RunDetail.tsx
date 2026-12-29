'use client'

import type { ImageWorkflowItem, ImageWorkflowRun } from '../../../../../../lib/image-workflow-types.ts'
import { configText, progressItems, statusLabel, timeText } from './image-format.ts'
import type { ImageWorkflowController } from './image-workflow-state.ts'
import styles from './image-workflows.module.css'

function ItemInvocation({ item }: { item: ImageWorkflowItem }) {
  if (!item.invocation) {
    return (
      <p className={styles.itemMuted} data-testid="image-workflow-run-item-invocation">
        模型调用：未提交
      </p>
    )
  }
  const model = [item.invocation.provider, item.invocation.modelId].filter(Boolean).join('/')
  return (
    <p
      className={styles.itemMuted}
      data-testid="image-workflow-run-item-invocation"
      data-invocation-id={item.invocation.invocationId}
      data-invocation-status={item.invocation.status}
    >
      模型调用 <code>{item.invocation.invocationId}</code> · {item.invocation.status}
      {model.length > 0 ? ` · ${model}` : ''}
    </p>
  )
}

function ItemArchive({ item }: { item: ImageWorkflowItem }) {
  const registered = Array.isArray(item.result?.registered) ? item.result.registered : []
  return (
    <div
      className={styles.archiveList}
      data-testid="image-workflow-run-item-archive"
      data-registered-count={registered.length}
    >
      {registered.length === 0 ? <span className={styles.itemMuted}>暂无归档版本</span> : null}
      {registered.map((entry, index) => {
        const bytes = typeof entry.version.byteSize === 'number' ? ` · ${entry.version.byteSize} B` : ''
        return (
          <div
            key={`${entry.assetId}-${entry.version.versionId}-${index}`}
            className={styles.archiveItem}
            data-testid="image-workflow-run-item-registered"
            data-asset-id={entry.assetId}
            data-version-id={entry.version.versionId}
            data-sha256={entry.version.sha256}
          >
            <span>
              归档素材 <code>{entry.assetId}</code>
              {entry.assetName ? ` · ${entry.assetName}` : ''}
            </span>
            <span>
              版本 <code>{entry.version.versionId}</code>
              {bytes}
            </span>
            <span className={styles.hashLine}>
              SHA-256 <code>{entry.version.sha256}</code>
            </span>
          </div>
        )
      })}
    </div>
  )
}

function ItemActions({
  wf,
  item,
  canWrite,
  busy,
}: {
  wf: ImageWorkflowController
  item: ImageWorkflowItem
  canWrite: boolean
  busy: boolean
}) {
  if (!canWrite) return null
  if (item.status === 'failed')
    return (
      <button
        className={styles.smallButton}
        disabled={!canWrite || busy}
        onClick={() => wf.retryItem(item.itemId)}
      >
        仅重试此项
      </button>
    )
  const active = item.status === 'pending' || item.status === 'running'
  const locked = !canWrite || busy
  return (
    <div className={styles.toolbar}>
      <button
        type="button"
        className={styles.smallButton}
        data-testid="image-workflow-item-check-button"
        data-item-id={item.itemId}
        disabled={locked || !active}
        onClick={() => {
          wf.checkItem(item.itemId)
        }}
      >
        {wf.state.busy === `check-${item.itemId}` ? '查单中…' : '查单'}
      </button>
      <button
        type="button"
        className={styles.smallButtonDanger}
        data-testid="image-workflow-item-cancel-button"
        data-item-id={item.itemId}
        disabled={locked || !active}
        onClick={() => {
          wf.cancelItem(item.itemId)
        }}
      >
        {wf.state.busy === `cancel-${item.itemId}` ? '取消中…' : '取消该项'}
      </button>
    </div>
  )
}

function ArchiveDetails({ item }: { item: ImageWorkflowItem }) {
  return (
    <details>
      <summary>参数、调用与归档版本</summary>{' '}
      <span className={styles.itemMuted} data-testid="image-workflow-run-item-variables">
        变量 {JSON.stringify(item.variables)}
      </span>
      <ItemInvocation item={item} />
      <div className={styles.archiveBlock}>
        <span className={styles.miniLabel}>归档版本</span>
        <ItemArchive item={item} />
      </div>
    </details>
  )
}

function RunItemCard({
  wf,
  item,
  canWrite,
  busy,
}: {
  wf: ImageWorkflowController
  item: ImageWorkflowItem
  canWrite: boolean
  busy: boolean
}) {
  return (
    <li
      className={styles.runItem}
      data-testid="image-workflow-run-item"
      data-item-id={item.itemId}
      data-item-status={item.status}
      data-position={item.position}
    >
      <div className={styles.itemHead}>
        <div>
          <strong>
            第 {item.position + 1} 项 · {item.label || '未命名'}
          </strong>
        </div>
        <span
          className={styles.statusPill}
          data-testid="image-workflow-run-item-status"
          data-status={item.status}
        >
          {statusLabel(item.status)}
        </span>
      </div>
      <p className={styles.promptBlock}>
        <span className={styles.miniLabel}>渲染提示词</span>
        <span className={styles.designPreview} data-testid="image-workflow-run-item-prompt">
          {typeof item.parameters.prompt === 'string' ? item.parameters.prompt : item.prompt}
        </span>
      </p>
      <ArchiveDetails item={item} />
      {item.error ? (
        <div
          className={styles.itemError}
          data-testid="image-workflow-run-item-error"
          data-error-code={item.error.code}
        >
          {item.error.code} · {item.error.message}
        </div>
      ) : null}
      <ItemActions wf={wf} item={item} canWrite={canWrite} busy={busy} />
    </li>
  )
}

function RunVersionInfo({ run }: { run: ImageWorkflowRun }) {
  return (
    <dl
      className={styles.versionGrid}
      data-testid="image-workflow-run-version"
      data-template-id={run.templateId}
      data-template-version={run.templateVersion}
      data-snapshot-hash={run.templateSnapshotHash}
      data-canvas-id={run.canvasId}
      data-canvas-version={run.canvasVersion}
    >
      <div>
        <dt>冻结模板</dt>
        <dd>
          {run.templateName} · v{run.templateVersion}
        </dd>
      </div>
      <div>
        <dt>模板快照哈希</dt>
        <dd>
          <code>{run.templateSnapshotHash}</code>
        </dd>
      </div>
      <div>
        <dt>画布版本</dt>
        <dd>
          {run.canvasId} · v{run.canvasVersion}
        </dd>
      </div>
      <div>
        <dt>节点配置</dt>
        <dd>
          {run.nodeId} · {configText(run.config)}
        </dd>
      </div>
    </dl>
  )
}

function RunProgress({ run }: { run: ImageWorkflowRun }) {
  return (
    <dl
      className={styles.progressGrid}
      data-testid="image-workflow-run-progress"
      data-total={run.progress.total}
      data-pending={run.progress.pending}
      data-running={run.progress.running}
      data-succeeded={run.progress.succeeded}
      data-failed={run.progress.failed}
      data-cancelled={run.progress.cancelled}
    >
      {progressItems(run.progress).map((entry) => (
        <div key={entry.key} data-testid={`image-workflow-progress-${entry.key}`}>
          <dt>{entry.label}</dt>
          <dd>{entry.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function RunDetailHead({
  wf,
  run,
  canWrite,
}: {
  wf: ImageWorkflowController
  run: ImageWorkflowRun
  canWrite: boolean
}) {
  const locked = !canWrite || wf.state.busy !== null
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>
          批量运行状态{' '}
          <span
            className={styles.statusPill}
            data-testid="image-workflow-run-status"
            data-status={run.status}
          >
            {statusLabel(run.status)}
          </span>
        </h2>
        <p className={styles.panelNote}>
          创建 {timeText(run.createdAt)} · 完成 {timeText(run.completedAt)}
        </p>
      </div>
      {canWrite ? (
        <button
          type="button"
          className={styles.smallButton}
          data-testid="image-workflow-refresh-button"
          disabled={locked}
          onClick={wf.refreshActive}
        >
          {wf.state.busy === 'refresh' ? '刷新中…' : '刷新查单'}
        </button>
      ) : null}
    </div>
  )
}

type RunDetailAttrs = {
  runId: string
  status: string
  templateVersion: number | string
  templateSnapshotHash: string
  canvasVersion: number | string
}

const EMPTY_DETAIL: RunDetailAttrs = {
  runId: '',
  status: '',
  templateVersion: '',
  templateSnapshotHash: '',
  canvasVersion: '',
}

function detailAttrs(run: ImageWorkflowRun | null): RunDetailAttrs {
  if (run === null) return EMPTY_DETAIL
  return {
    runId: run.runId,
    status: run.status,
    templateVersion: run.templateVersion,
    templateSnapshotHash: run.templateSnapshotHash,
    canvasVersion: run.canvasVersion,
  }
}

function RunDetailBody({
  wf,
  run,
  canWrite,
}: {
  wf: ImageWorkflowController
  run: ImageWorkflowRun
  canWrite: boolean
}) {
  const busy = wf.state.busy !== null
  return (
    <>
      <RunDetailHead wf={wf} run={run} canWrite={canWrite} />
      <details>
        <summary>运行与版本详情</summary>
        <code>{run.runId}</code>
        <RunVersionInfo run={run} />
      </details>
      <RunProgress run={run} />
      <ul className={styles.runItems} data-testid="image-workflow-run-items">
        {run.items.map((item) => (
          <RunItemCard key={item.itemId} wf={wf} item={item} canWrite={canWrite} busy={busy} />
        ))}
      </ul>
    </>
  )
}

export function RunDetail({
  wf,
  run,
  canWrite,
}: {
  wf: ImageWorkflowController
  run: ImageWorkflowRun | null
  canWrite: boolean
}) {
  const detail = detailAttrs(run)
  return (
    <section
      className={styles.panel}
      data-testid="image-workflow-run-detail"
      data-run-id={detail.runId}
      data-run-status={detail.status}
      data-template-version={detail.templateVersion}
      data-template-snapshot-hash={detail.templateSnapshotHash}
      data-canvas-version={detail.canvasVersion}
    >
      {run === null ? (
        <p className={styles.emptyNote} data-testid="image-workflow-run-empty-detail">
          {canWrite ? '暂无运行详情；完成一次批量运行后在此查看进度、归档与查单操作。' : '暂无运行详情。'}
        </p>
      ) : (
        <RunDetailBody wf={wf} run={run} canWrite={canWrite} />
      )}
    </section>
  )
}
