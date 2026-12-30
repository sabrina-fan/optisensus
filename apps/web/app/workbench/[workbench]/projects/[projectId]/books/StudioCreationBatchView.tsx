'use client'

import {
  batchLimitLabel,
  type CreationBatch,
  type CreationBatchItem,
  type CreationBatchStatus,
  type CreationBatchSummary,
} from '../../../../../../lib/book-studio-creation-batch-client.ts'
import type { CreationCatalog } from '../../../../../../lib/book-studio-creation-client.ts'
import { modeLabelOf } from './studio-creation-model.ts'
import type { CreationBatchStateController } from './useStudioCreationBatchState.ts'
import type { CreationActionsController } from './useStudioCreationActions.ts'
import styles from './book-studio.module.css'
import batchStyles from './batch.module.css'
import statusStyles from './status.module.css'

const BATCH_STATUS_LABEL: Record<CreationBatch['status'], string> = {
  running: '处理中',
  'awaiting-confirmation': '待确认自由创作',
  completed: '已完成',
  partial: '部分失败待补交',
  failed: '全部失败待补交',
}

const ITEM_STATUS_LABEL: Record<CreationBatchItem['status'], string> = {
  pending: '排队',
  cancelled: '已取消',
  running: '处理中',
  completed: '已完成',
  failed: '失败',
  'awaiting-confirmation': '待确认',
}

const ENROLL_LABEL: Record<string, string> = {
  enrolled: '已自动入工程',
  skipped: '未入工程（跳过）',
  failed: '入工程失败',
}

function BatchCounts({ summary }: { summary: CreationBatchSummary }) {
  const entries: [string, string, number][] = [
    ['total', '总数', summary.total],
    ['completed', '已完成', summary.completed],
    ['failed', '失败', summary.failed],
    ['awaiting', '待确认', summary.awaitingConfirmation],
    ['pending', '排队', summary.pending],
    ['cancelled', '已取消', summary.cancelled],
    ['running', '处理中', summary.running],
    ['enrolled', '已入工程', summary.enrolled],
    ['enroll-failed', '入工程失败', summary.enrollFailed],
    ['retried', '已补交', summary.retried],
  ]
  return (
    <div className={batchStyles.batchCounts}>
      {entries.map(([key, label, value]) => (
        <span key={key} data-testid={`creation-batch-${key}`}>
          {label} {value}
        </span>
      ))}
    </div>
  )
}

function casTextOf(cas: Record<string, number> | null): string {
  if (cas === null) return '尚未记录'
  const entries = Object.entries(cas)
  if (entries.length === 0) return '无'
  return entries.map(([key, value]) => `${key} ${value}`).join(' · ')
}

function BatchMetrics({ summary }: { summary: CreationBatchSummary }) {
  const concurrency = summary.concurrency
  const reserved = `${concurrency.peakReservedBytes}/${concurrency.diskBudgetBytes} 字节`
  return (
    <div className={batchStyles.batchMetrics} data-testid="creation-batch-metrics">
      <span>
        记录时平台并发上限 {concurrency.maxParallel} · 峰值在跑 {concurrency.peakActive} · 峰值排队{' '}
        {concurrency.peakQueued} · 峰值预留 {reserved}
      </span>
      <span>CAS：{casTextOf(summary.cas)}</span>
      <span>
        耗时 {summary.elapsedMs} ms · 更新于 {summary.updatedAt}
      </span>
    </div>
  )
}

function enrollTextOf(item: CreationBatchItem): string {
  if (item.enroll === null) return '尚未入工程'
  const label = ENROLL_LABEL[item.enroll.status] ?? item.enroll.status
  const detail = item.enroll.projectId ? `工程 ${item.enroll.projectId}` : (item.enroll.note ?? '无工程')
  return `${label} · ${detail}`
}

function ItemError({ item }: { item: CreationBatchItem }) {
  if (item.status !== 'failed') return null
  return (
    <span className={batchStyles.pairingAmbiguous} data-testid="creation-batch-item-error">
      {item.errorCode ?? '未知错误'}
      {item.stage ? ` · 阶段 ${item.stage}` : ''}
      {item.errorMessage ? ` · ${item.errorMessage}` : ''}
    </span>
  )
}

type ItemRowProps = {
  item: CreationBatchItem
  catalog: CreationCatalog
  locked: boolean
  onRetry: (index: number) => void
}

function itemDataOf(item: CreationBatchItem) {
  return {
    'data-testid': 'creation-batch-run-item',
    'data-index': item.index,
    'data-mode': item.mode,
    'data-status': item.status,
    'data-run-id': item.runId ?? '',
    'data-export-id': item.exportId ?? '',
    'data-style-id': item.styleId ?? '',
    'data-layout': item.layoutOption ?? '',
    'data-attempts': item.attempts,
    'data-enrolled': String(item.enroll?.status === 'enrolled'),
    'data-enroll-status': item.enroll?.status ?? 'none',
  }
}

function itemTitleOf(item: CreationBatchItem, catalog: CreationCatalog): string {
  return `第 ${item.index} 条 · ${modeLabelOf(catalog, item.mode)} · ${ITEM_STATUS_LABEL[item.status] ?? item.status}`
}

function itemMetaOf(item: CreationBatchItem): string {
  const style = item.styleId ?? '-'
  const layout = item.layoutOption ?? '-'
  const runId = item.runId ?? '-'
  return `草稿 ${item.draftId} · 风格 ${style} · 版式 ${layout} · 尝试 ${item.attempts} · 运行 ${runId}`
}

function ItemRetryButton({
  index,
  locked,
  onRetry,
}: {
  index: number
  locked: boolean
  onRetry: (index: number) => void
}) {
  return (
    <button
      type="button"
      className={styles.smallButton}
      data-testid="creation-batch-retry"
      disabled={locked}
      onClick={() => onRetry(index)}
    >
      补交第 {index} 条
    </button>
  )
}

function BatchItemRow({ item, catalog, locked, onRetry }: ItemRowProps) {
  return (
    <li className={styles.record} {...itemDataOf(item)}>
      <div className={`${styles.cardHead} ${batchStyles.rowHead}`}>
        <strong>{itemTitleOf(item, catalog)}</strong>
        {item.status === 'failed' ? (
          <ItemRetryButton index={item.index} locked={locked} onRetry={onRetry} />
        ) : null}
      </div>
      <span className={styles.hint}>{itemMetaOf(item)}</span>
      <span className={styles.hint}>
        成片 {item.exportId ?? '-'} · {enrollTextOf(item)}
      </span>
      <ItemError item={item} />
    </li>
  )
}

function BatchItems({
  batch,
  catalog,
  locked,
  onRetry,
}: {
  batch: CreationBatch
  catalog: CreationCatalog
  locked: boolean
  onRetry: (index: number) => void
}) {
  return (
    <ol className={batchStyles.batchItems} data-testid="creation-batch-items">
      {batch.items.map((item) => (
        <BatchItemRow
          key={`${batch.id}:${item.index}`}
          item={item}
          catalog={catalog}
          locked={locked}
          onRetry={onRetry}
        />
      ))}
    </ol>
  )
}

function BatchActions({
  batch,
  locked,
  loading,
  onRefresh,
  onRetryFailed,
}: {
  batch: CreationBatch | null
  locked: boolean
  loading: boolean
  onRefresh: () => void
  onRetryFailed: () => void
}) {
  const failed = batch?.items.filter((item) => item.status === 'failed').length ?? 0
  const active = batch?.status === 'running'
  return (
    <div className={styles.creationActions}>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="creation-batch-refresh"
        disabled={loading}
        onClick={onRefresh}
      >
        {loading ? '刷新中…' : '刷新批次与状态'}
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="creation-batch-retry-failed"
        disabled={locked || active || failed === 0}
        onClick={onRetryFailed}
      >
        重试全部失败（{failed}）
      </button>
    </div>
  )
}

function BatchStatusLine({ status }: { status: CreationBatchStatus | null }) {
  if (status === null) return null
  const scheduler = Object.entries(status.scheduler)
    .map(([key, value]) => `${key} ${value}`)
    .join(' · ')
  return (
    <details
      className={batchStyles.batchMetrics}
      data-testid="creation-batch-status"
      data-work-temp-files={status.workTempFiles}
    >
      <summary>调度详情</summary>
      <span>
        调度：{scheduler} · 临时文件 {status.workTempFiles} 个
      </span>
      <span>工作目录：{status.workRoot}</span>
    </details>
  )
}

type BatchViewProps = {
  batchState: CreationBatchStateController
  actions: CreationActionsController
  catalog: CreationCatalog
  busy: boolean
  canWrite: boolean
}

type FilterProps = Pick<BatchViewProps, 'batchState' | 'canWrite'>
function BatchHeader({ batchState }: { batchState: CreationBatchStateController }) {
  const { batch } = batchState
  return (
    <div className={styles.blockHead}>
      <strong>
        {batchState.all ? '全部批次' : '制作批次'}
        {batch ? ` ${batch.id}` : ''}
        {batch
          ? ` · ${batch.status === 'partial' && batch.summary.cancelled ? '含已取消项' : BATCH_STATUS_LABEL[batch.status]}`
          : ''}
      </strong>
      <span className={styles.hint}>
        {batch
          ? `自动入工程 ${batch.enroll ? '开启' : '关闭'}`
          : batchState.all
            ? '选择一批查看逐条结果'
            : '提交批量创作后在此查看摘要与单条补交'}
      </span>
    </div>
  )
}
function BatchFilter({ batchState, canWrite }: FilterProps) {
  const { batch } = batchState
  return (
    <>
      <div className={batchStyles.filter}>
        <label>
          查看批次
          <select
            value={batch?.id ?? ''}
            disabled={batchState.loading}
            onChange={(event) => batchState.select(event.target.value)}
          >
            <option value="">全部批次（{batchState.batches.length}）</option>
            {batchState.batches.map((row) => (
              <option key={row.id} value={row.id}>
                {new Date(row.createdAt).toLocaleString('zh-CN')} · {row.summary.total} 条 ·{' '}
                {row.id.slice(-6)}
              </option>
            ))}
          </select>
        </label>
        {batch && batch.summary.pending > 0 && canWrite ? (
          <button
            type="button"
            className="os-button os-button--secondary"
            disabled={batchState.loading}
            onClick={() => void batchState.cancel()}
          >
            取消本批排队项
          </button>
        ) : null}
      </div>
      {batchState.notice ? (
        <p role="status" className={styles.note}>
          {batchState.notice}
        </p>
      ) : null}
      {batchState.all
        ? batchState.batches.map((row) => (
            <div key={row.id} className={styles.record}>
              <button
                className={styles.smallButton}
                type="button"
                disabled={batchState.loading}
                onClick={() => batchState.select(row.id)}
              >
                查看 {row.id}
              </button>
              <BatchCounts summary={row.summary} />
            </div>
          ))
        : null}
    </>
  )
}

export function StudioCreationBatchView(props: BatchViewProps) {
  const { batchState, actions, catalog, busy, canWrite } = props
  const batch = batchState.batch
  const locked = !canWrite || busy
  return (
    <section
      className={`${statusStyles.creationRunList} ${styles.outputCard}`}
      data-testid="creation-batch-view"
    >
      <BatchHeader batchState={batchState} />
      <BatchFilter batchState={batchState} canWrite={canWrite} />
      {batchState.loading ? (
        <p className={styles.note} data-testid="creation-batch-loading">
          正在刷新批次与调度状态…
        </p>
      ) : null}
      {batch ? (
        <div
          className={`${styles.record} ${styles.batchCard}`}
          data-testid="creation-batch-summary"
          data-batch-id={batch.id}
          data-status={batch.status}
        >
          <strong role="status" data-testid="creation-batch-live">
            {batchLimitLabel(batch.summary)}
          </strong>
          <BatchCounts summary={batch.summary} />
          {batch.summary.total > batch.items.length && (
            <p className={styles.note}>汇总包含已移除的 {batch.summary.total - batch.items.length} 项。</p>
          )}
          <BatchMetrics summary={batch.summary} />
          <BatchItems
            batch={batch}
            catalog={catalog}
            locked={locked}
            onRetry={(index) => actions.retryBatch([index])}
          />
        </div>
      ) : null}
      <BatchActions
        batch={batch}
        locked={locked}
        loading={batchState.loading}
        onRefresh={actions.refreshBatch}
        onRetryFailed={() => actions.retryBatch()}
      />
      <BatchStatusLine status={batchState.status} />
    </section>
  )
}
