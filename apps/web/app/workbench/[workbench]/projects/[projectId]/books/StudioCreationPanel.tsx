'use client'

import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { StudioCreationBatchView } from './StudioCreationBatchView.tsx'
import { StudioCreationForm } from './StudioCreationForm.tsx'
import { StudioCreationPairing } from './StudioCreationPairing.tsx'
import { StudioCreationRuns } from './StudioCreationRuns.tsx'
import { billingSummary, modeLabelOf } from './studio-creation-model.ts'
import { useCreationActions } from './useStudioCreationActions.ts'
import { useCreationBatchState } from './useStudioCreationBatchState.ts'
import {
  useCreationBatch,
  useCreationCatalog,
  useCreationFeedback,
  useCreationSelection,
  type CreationCatalogController,
  type CreationFeedbackController,
} from './useStudioCreation.ts'
import styles from './book-studio.module.css'
import statusStyles from './status.module.css'

function CreationMessages({
  catalogState,
  feedback,
  batchState,
}: {
  catalogState: CreationCatalogController
  feedback: CreationFeedbackController
  batchState: ReturnType<typeof useCreationBatchState>
}) {
  const error = catalogState.error ?? feedback.error ?? batchState.error
  return (
    <>
      {error ? (
        <p className={statusStyles.warning} data-testid="creation-error">
          {error}
        </p>
      ) : null}
      {feedback.notice ? (
        <p className={styles.note} role="status" data-testid="creation-notice">
          {feedback.notice}
        </p>
      ) : null}
    </>
  )
}

type CreationOverviewProps = {
  catalog: NonNullable<ReturnType<typeof useCreationCatalog>['catalog']>
  draft: StudioDraft | null
  selection: ReturnType<typeof useCreationSelection>
  batch: ReturnType<typeof useCreationBatch>
}

type CreationMetricProps = {
  label: string
  value: string
  detail: string
  className?: string | undefined
  testId?: string | undefined
}

function selectedStyleSummary(
  selection: ReturnType<typeof useCreationSelection>,
  freeModel: CreationOverviewProps['catalog']['freeModels'][number] | undefined,
): string {
  if (selection.mode === 'follow') {
    return selection.sourceExportId ? '已选历史成片' : '待选历史成片'
  }
  if (selection.mode === 'free') return freeModel?.displayName ?? '待选自由模型'
  if (selection.mode === 'pick' && selection.styleIds.length > 0) {
    return `已选 ${selection.styleIds.length} 款风格`
  }
  return '按当前稿件自动编排'
}

function overviewModel({ catalog, selection }: Pick<CreationOverviewProps, 'catalog' | 'selection'>) {
  const freeModel = catalog.freeModels.find((model) => model.profileKey === selection.profileKey)
  const billing =
    freeModel?.billing ?? selection.plan?.billing ?? catalog.runs.find((run) => run.billing)?.billing ?? null
  const completed = catalog.runs.filter((run) => run.status === 'completed').length
  const awaiting = catalog.runs.filter((run) => run.status === 'awaiting-confirmation').length
  const failed = catalog.runs.filter((run) => run.status === 'failed').length
  return { billing, completed, awaiting, failed, selectedStyles: selectedStyleSummary(selection, freeModel) }
}

function CreationMetric({ label, value, detail, className, testId }: CreationMetricProps) {
  return (
    <div
      className={className ? `${styles.creationMetric} ${className}` : styles.creationMetric}
      data-testid={testId}
    >
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  )
}

function CreationOverview({ catalog, draft, selection, batch }: CreationOverviewProps) {
  const model = overviewModel({ catalog, selection })
  const billingDetail = model.billing
    ? `${billingSummary(model.billing)} · 定价规则 ${model.billing.pricingRuleId ?? '未绑定'} · 版本 ${model.billing.pricingRuleVersion ?? '-'}`
    : '定价规则在创作计划或模型确认单中展示'
  return (
    <div className={styles.creationOverview} data-testid="creation-overview">
      <CreationMetric
        label="制作目标"
        value={modeLabelOf(catalog, selection.mode)}
        detail={`稿件 v${draft?.revision ?? '-'} · ${model.selectedStyles}`}
      />
      <CreationMetric
        label="生成队列"
        value={`队列 ${batch.entries.length}/30`}
        detail={batch.entries.length ? '已入队，提交前不会扣费' : '按当前模式加入单条或批量任务'}
      />
      <CreationMetric
        label="费用与预算"
        value={model.billing ? '计费 · 提交前核对' : '计费 · 入队不扣费'}
        detail={billingDetail}
        className={styles.creationCost}
        testId="creation-cost-summary"
      />
      <CreationMetric
        label="创作记录"
        value={catalog.runs.length ? `${catalog.runs.length} 条` : '暂无记录'}
        detail={`已完成 ${model.completed} · 待确认 ${model.awaiting} · 失败 ${model.failed}`}
      />
    </div>
  )
}

type PanelProps = {
  projectId: string
  workspaceId: string
  base: string
  book: StudioBookDetail
  draft: StudioDraft | null
  canWrite: boolean
  onApplyBook: (detail: StudioBookDetail) => void
}

type CreationContentProps = {
  workspaceId: string
  base: string
  catalog: NonNullable<ReturnType<typeof useCreationCatalog>['catalog']>
  book: StudioBookDetail
  draft: StudioDraft | null
  canWrite: boolean
  selection: ReturnType<typeof useCreationSelection>
  feedback: CreationFeedbackController
  batch: ReturnType<typeof useCreationBatch>
  batchState: ReturnType<typeof useCreationBatchState>
  actions: ReturnType<typeof useCreationActions>
  catalogState: CreationCatalogController
}

function CreationContent(props: CreationContentProps) {
  const { base, catalog, book, draft, canWrite, selection, feedback, batch, batchState, actions } = props
  const busy = feedback.busy !== null
  return (
    <div className={styles.creationBody}>
      <div className={styles.composerSurface}>
        <StudioCreationForm
          catalogState={props.catalogState}
          workspaceId={props.workspaceId}
          book={book}
          draft={draft}
          canWrite={canWrite}
          catalog={catalog}
          selection={selection}
          feedback={feedback}
          batch={batch}
          actions={actions}
        />
      </div>
      <StudioCreationPairing base={base} bookId={book.id} canWrite={canWrite} />
      <div className={styles.creationOutputGrid}>
        <StudioCreationBatchView
          batchState={batchState}
          actions={actions}
          catalog={catalog}
          busy={busy}
          canWrite={canWrite}
        />
        <StudioCreationRuns
          runs={catalog.runs}
          catalog={catalog}
          batch={batch}
          feedback={feedback}
          canWrite={canWrite}
          actions={actions}
        />
      </div>
    </div>
  )
}

function useCreationPanelController(props: PanelProps) {
  const { base, book, draft, canWrite, onApplyBook } = props
  const catalogState = useCreationCatalog(base, book)
  const selection = useCreationSelection(catalogState.catalog, book, draft, props.projectId)
  const feedback = useCreationFeedback()
  const batchState = useCreationBatchState(base, book.id, catalogState.catalog)
  const batch = useCreationBatch(book.id, batchState.status?.scheduler.maxParallel)
  const actions = useCreationActions({
    base,
    book,
    canWrite,
    selection,
    catalogState,
    feedback,
    batch,
    batchState,
    onApplyBook,
  })
  return { catalogState, selection, feedback, batch, batchState, actions, catalog: catalogState.catalog }
}

function CreationIntro({ canWrite }: { canWrite: boolean }) {
  return (
    <>
      <header className={styles.creationIntro}>
        <span className={styles.eyebrow}>生成与队列</span>
        <h2>创作与批量出片</h2>
        <p className={styles.note}>
          选择一种创作方式，单条或批量入队。费用在提交与模型确认前展示，批量任务可逐条补交。
        </p>
      </header>
      {!canWrite ? (
        <p className={styles.note} data-testid="creation-readonly">
          当前角色为只读，可查看创作模式、计划与历史记录，不能提交或确认自由创作。
        </p>
      ) : null}
    </>
  )
}

function CreationCatalogContent(props: CreationContentProps & { draft: StudioDraft | null }) {
  return (
    <>
      <CreationOverview
        catalog={props.catalog}
        draft={props.draft}
        selection={props.selection}
        batch={props.batch}
      />
      <CreationContent {...props} />
    </>
  )
}

export function StudioCreationPanel(props: PanelProps) {
  const { workspaceId, base, book, draft, canWrite } = props
  const state = useCreationPanelController(props)
  return (
    <section
      className={`${styles.panel} ${styles.creationPanel}`}
      id={state.catalog ? undefined : 'queue'}
      tabIndex={-1}
      data-testid="book-studio-creation-panel"
      data-busy={state.feedback.busy ?? ''}
      data-mode={state.selection.mode}
      data-can-write={String(canWrite)}
    >
      <CreationIntro canWrite={canWrite} />
      <CreationMessages
        catalogState={state.catalogState}
        feedback={state.feedback}
        batchState={state.batchState}
      />
      {state.catalogState.loading && state.catalog === null ? (
        <p className={styles.note} data-testid="creation-loading">
          正在加载五种创作模式、风格图鉴与自由创作模型…
        </p>
      ) : null}
      {state.catalog !== null ? (
        <CreationCatalogContent
          workspaceId={workspaceId}
          base={base}
          catalog={state.catalog}
          book={book}
          draft={draft}
          canWrite={canWrite}
          selection={state.selection}
          feedback={state.feedback}
          batch={state.batch}
          batchState={state.batchState}
          actions={state.actions}
          catalogState={state.catalogState}
        />
      ) : null}
    </section>
  )
}
