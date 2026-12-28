'use client'

import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { editingActionsFor, productionActionsFor } from './book-studio-actions.ts'
import { canPublishDraft, chosenLayoutOf, isLayoutStale } from './book-studio-format.ts'
import { StudioCitations } from './StudioCitations.tsx'
import { StudioReferences, type ReferenceScope } from './StudioReferences.tsx'
import { AudioPanel } from './StudioAudioPanel.tsx'
import { LayoutPanel } from './StudioLayoutPanel.tsx'
import { StudioPublishPanel } from './StudioPublishPanel.tsx'
import { ScriptPanel } from './StudioScriptPanel.tsx'
import type { StudioRun } from './useBookStudio.ts'
import styles from './book-studio.module.css'

export type EditorForm = {
  script: string
  setScript: (value: string) => void
  category: string
  setCategory: (value: string) => void
  chosenOption: number | null
  setChosenOption: (option: number) => void
}

function DraftHeader() {
  return (
    <div className={styles.panelHead}>
      <div>
        <p className={styles.eyebrow}>制作草稿</p>
        <h2>配音、对齐、排版与出片</h2>
        <p className={styles.note}>
          改稿或更换配音会使旧对齐结果和旧审批失效，原音频保持完整并保留历史成片记录；一键出片与分步确认共用同一套锁定和审批规则。
        </p>
      </div>
    </div>
  )
}

function DraftTabs({
  drafts,
  activeId,
  onSelect,
}: {
  drafts: StudioDraft[]
  activeId: string | null
  onSelect: (draftId: string) => void
}) {
  return (
    <div className={styles.draftTabs} data-testid="book-studio-drafts">
      {drafts.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className={styles.draftTab}
          data-testid="book-studio-draft-tab"
          data-draft-id={entry.id}
          data-active={String(entry.id === activeId)}
          aria-pressed={entry.id === activeId}
          onClick={() => onSelect(entry.id)}
        >
          {entry.title || '未命名草稿'} · v{entry.revision}
        </button>
      ))}
    </div>
  )
}

type DraftEditorProps = {
  base: string
  book: StudioBookDetail
  draft: StudioDraft
  busy: string | null
  canWrite: boolean
  run: StudioRun
  form: EditorForm
}

type EditingActions = ReturnType<typeof editingActionsFor>
type ProductionActions = ReturnType<typeof productionActionsFor>

function DraftScriptColumn({
  draft,
  busy,
  canWrite,
  form,
  editing,
  onLock,
}: {
  draft: StudioDraft
  busy: string | null
  canWrite: boolean
  form: EditorForm
  editing: EditingActions
  onLock: () => void
}) {
  return (
    <div className={styles.column}>
      <ScriptPanel
        draft={draft}
        script={form.script}
        onScriptChange={form.setScript}
        category={form.category}
        onCategoryChange={form.setCategory}
        canWrite={canWrite}
        busy={busy}
        onSave={editing.save}
      />
      <AudioPanel
        draft={draft}
        busy={busy}
        canWrite={canWrite}
        onUploadAudio={editing.uploadAudio}
        onLock={onLock}
      />
    </div>
  )
}

function DraftProductionColumn({
  base,
  bookId,
  draft,
  busy,
  canWrite,
  form,
  layoutStale,
  canPublish,
  chosenLayout,
  production,
}: {
  draft: StudioDraft
  busy: string | null
  canWrite: boolean
  form: EditorForm
  layoutStale: boolean
  canPublish: boolean
  chosenLayout: ReturnType<typeof chosenLayoutOf>
  base: string
  bookId: string
  production: ProductionActions
}) {
  return (
    <div className={styles.column}>
      <LayoutPanel
        draft={draft}
        layoutStale={layoutStale}
        chosenOption={form.chosenOption}
        chosenLayout={chosenLayout}
        busy={busy}
        canWrite={canWrite}
        onChoose={form.setChosenOption}
        onGenerate={production.generateLayouts}
        onApprove={production.approve}
      />
      <StudioPublishPanel
        base={base}
        bookId={bookId}
        draft={draft}
        canPublish={canPublish}
        busy={busy}
        canWrite={canWrite}
        onFinal={production.finalize}
        onOneClick={production.oneClick}
      />
    </div>
  )
}

function DraftEditor(props: DraftEditorProps) {
  const { base, book, draft, busy, canWrite, run, form } = props
  const editing = editingActionsFor({
    base,
    bookId: book.id,
    draft,
    run,
    script: form.script,
    category: form.category,
  })
  const production = productionActionsFor({ base, bookId: book.id, draft, run })
  const layoutStale = isLayoutStale(draft)
  const canPublish = canPublishDraft(draft)
  const chosenLayout = chosenLayoutOf(draft, form.chosenOption)
  return (
    <div
      className={styles.draftBody}
      data-testid="book-studio-draft"
      data-draft-id={draft.id}
      data-revision={draft.revision}
      data-stage={draft.stage}
    >
      <StudioCitations book={book} source={draft} />
      <div className={styles.draftGrid}>
        <DraftScriptColumn
          draft={draft}
          busy={busy}
          canWrite={canWrite}
          form={form}
          editing={editing}
          onLock={production.lock}
        />
        <DraftProductionColumn
          base={base}
          bookId={book.id}
          draft={draft}
          busy={busy}
          canWrite={canWrite}
          form={form}
          layoutStale={layoutStale}
          canPublish={canPublish}
          chosenLayout={chosenLayout}
          production={production}
        />
      </div>
    </div>
  )
}

export function StudioDraftPanel({
  scope,
  base,
  book,
  draft,
  busy,
  canWrite,
  run,
  form,
  onSelectDraft,
}: {
  base: string
  book: StudioBookDetail
  scope: ReferenceScope
  draft: StudioDraft | null
  busy: string | null
  canWrite: boolean
  run: StudioRun
  form: EditorForm
  onSelectDraft: (draftId: string) => void
}) {
  return (
    <section className={styles.panel} id="draft" tabIndex={-1} data-testid="book-studio-drafts-panel">
      <DraftHeader />
      {book.drafts.length === 0 ? (
        <p className={styles.note} data-testid="book-studio-no-drafts">
          还没有制作草稿，请先选择一条候选稿件。
        </p>
      ) : (
        <>
          <DraftTabs drafts={book.drafts} activeId={draft?.id ?? null} onSelect={onSelectDraft} />
          {draft ? (
            <>
              {' '}
              <StudioReferences
                key={draft.id}
                scope={scope}
                base={base}
                bookId={book.id}
                draft={draft}
                disabled={!canWrite || busy !== null}
                run={run}
              />{' '}
              <DraftEditor
                base={base}
                book={book}
                draft={draft}
                busy={busy}
                canWrite={canWrite}
                run={run}
                form={form}
              />
            </>
          ) : null}
        </>
      )}
    </section>
  )
}
