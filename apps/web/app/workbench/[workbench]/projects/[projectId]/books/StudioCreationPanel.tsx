'use client'

import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { StudioCreationBatchView } from './StudioCreationBatchView.tsx'
import { StudioCreationForm } from './StudioCreationForm.tsx'
import { StudioCreationPairing } from './StudioCreationPairing.tsx'
import { StudioCreationRuns } from './StudioCreationRuns.tsx'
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

type PanelProps = {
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
}

function CreationContent(props: CreationContentProps) {
  const { base, catalog, book, draft, canWrite, selection, feedback, batch, batchState, actions } = props
  const busy = feedback.busy !== null
  return (
    <>
      <StudioCreationForm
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
      <StudioCreationPairing base={base} bookId={book.id} canWrite={canWrite} />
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
    </>
  )
}

export function StudioCreationPanel({ workspaceId, base, book, draft, canWrite, onApplyBook }: PanelProps) {
  const catalogState = useCreationCatalog(base, book)
  const selection = useCreationSelection(catalogState.catalog, book, draft)
  const feedback = useCreationFeedback()
  const batch = useCreationBatch()
  const batchState = useCreationBatchState(base, book.id, catalogState.catalog)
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
  const catalog = catalogState.catalog
  return (
    <section
      className={styles.panel}
      id={catalog ? undefined : 'queue'}
      tabIndex={-1}
      data-testid="book-studio-creation-panel"
      data-busy={feedback.busy ?? ''}
      data-mode={selection.mode}
      data-can-write={String(canWrite)}
    >
      <h2>创作与批量出片</h2>
      {!canWrite ? (
        <p className={styles.note} data-testid="creation-readonly">
          当前角色为只读，可查看创作模式、计划与历史记录，不能提交或确认自由创作。
        </p>
      ) : null}
      <CreationMessages catalogState={catalogState} feedback={feedback} batchState={batchState} />
      {catalogState.loading && catalog === null ? (
        <p className={styles.note} data-testid="creation-loading">
          正在加载五种创作模式、风格图鉴与自由创作模型…
        </p>
      ) : null}
      {catalog !== null ? (
        <CreationContent
          workspaceId={workspaceId}
          base={base}
          catalog={catalog}
          book={book}
          draft={draft}
          canWrite={canWrite}
          selection={selection}
          feedback={feedback}
          batch={batch}
          batchState={batchState}
          actions={actions}
        />
      ) : null}
    </section>
  )
}
