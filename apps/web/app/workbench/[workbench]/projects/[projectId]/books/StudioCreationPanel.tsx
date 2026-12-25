'use client'

import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { StudioCreationForm } from './StudioCreationForm.tsx'
import { StudioCreationRuns } from './StudioCreationRuns.tsx'
import { useCreationActions } from './useStudioCreationActions.ts'
import {
  useCreationBatch,
  useCreationCatalog,
  useCreationFeedback,
  useCreationSelection,
  type CreationCatalogController,
  type CreationFeedbackController,
} from './useStudioCreation.ts'
import styles from './book-studio.module.css'

function CreationHeader() {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>图书创作模式</p>
        <h2>五种图书创作模式与沙箱校验</h2>
        <p className={styles.note}>
          一键与批量均支持自由创作、智能匹配、全库随机、指定风格与爆款延续。指定风格按 1～30
          款边界匹配；爆款延续仅选择同一本书历史成片并换新配音与素材；自由创作先展示模型与计费条件，用户确认后才在无网一次性沙箱中打包渲染。
        </p>
      </div>
    </div>
  )
}

function CreationMessages({
  catalogState,
  feedback,
}: {
  catalogState: CreationCatalogController
  feedback: CreationFeedbackController
}) {
  const error = catalogState.error ?? feedback.error
  return (
    <>
      {error ? (
        <p className={styles.error} data-testid="creation-error">
          {error}
        </p>
      ) : null}
      {feedback.notice ? (
        <p className={styles.note} data-testid="creation-notice">
          {feedback.notice}
        </p>
      ) : null}
    </>
  )
}

type PanelProps = {
  base: string
  book: StudioBookDetail
  draft: StudioDraft | null
  canWrite: boolean
  onApplyBook: (detail: StudioBookDetail) => void
}

function CreationContent({
  catalog,
  book,
  draft,
  canWrite,
  selection,
  feedback,
  batch,
  actions,
}: {
  catalog: NonNullable<ReturnType<typeof useCreationCatalog>['catalog']>
  book: StudioBookDetail
  draft: StudioDraft | null
  canWrite: boolean
  selection: ReturnType<typeof useCreationSelection>
  feedback: CreationFeedbackController
  batch: ReturnType<typeof useCreationBatch>
  actions: ReturnType<typeof useCreationActions>
}) {
  return (
    <>
      <StudioCreationForm
        book={book}
        draft={draft}
        canWrite={canWrite}
        catalog={catalog}
        selection={selection}
        feedback={feedback}
        batch={batch}
        actions={actions}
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

export function StudioCreationPanel({ base, book, draft, canWrite, onApplyBook }: PanelProps) {
  const catalogState = useCreationCatalog(base, book)
  const selection = useCreationSelection(catalogState.catalog, book, draft)
  const feedback = useCreationFeedback()
  const batch = useCreationBatch()
  const actions = useCreationActions({
    base,
    book,
    canWrite,
    selection,
    catalogState,
    feedback,
    batch,
    onApplyBook,
  })
  const catalog = catalogState.catalog
  return (
    <section
      className={styles.panel}
      data-testid="book-studio-creation-panel"
      data-busy={feedback.busy ?? ''}
      data-mode={selection.mode}
      data-can-write={String(canWrite)}
    >
      <CreationHeader />
      {!canWrite ? (
        <p className={styles.note} data-testid="creation-readonly">
          当前角色为只读，可查看创作模式、计划与历史记录，不能提交或确认自由创作。
        </p>
      ) : null}
      <CreationMessages catalogState={catalogState} feedback={feedback} />
      {catalogState.loading && catalog === null ? (
        <p className={styles.note} data-testid="creation-loading">
          正在加载五种创作模式、风格图鉴与自由创作模型…
        </p>
      ) : null}
      {catalog !== null ? (
        <CreationContent
          catalog={catalog}
          book={book}
          draft={draft}
          canWrite={canWrite}
          selection={selection}
          feedback={feedback}
          batch={batch}
          actions={actions}
        />
      ) : null}
    </section>
  )
}
