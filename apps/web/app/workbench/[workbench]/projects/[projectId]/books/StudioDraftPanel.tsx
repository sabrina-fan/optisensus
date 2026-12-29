'use client'

import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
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
import copyStyles from './manuscript.module.css'

type EditorForm = {
  script: string
  setScript: (value: string) => void
  category: string
  setCategory: (value: string) => void
  chosenOption: number | null
  setChosenOption: (option: number) => void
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
    <div className={copyStyles.draftTabs} data-testid="book-studio-drafts">
      {drafts.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className={styles.tab}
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
      className={copyStyles.draftBody}
      data-testid="book-studio-draft"
      data-draft-id={draft.id}
      data-revision={draft.revision}
      data-stage={draft.stage}
    >
      <StudioCitations book={book} source={draft} />
      <WorkspaceLayout
        variant="editor"
        label="选镜与出片"
        tools={{
          label: '文案与配音',
          placement: 'before',
          children: (
            <DraftScriptColumn
              draft={draft}
              busy={busy}
              canWrite={canWrite}
              form={form}
              editing={editing}
              onLock={production.lock}
            />
          ),
        }}
      >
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
      </WorkspaceLayout>
    </div>
  )
}

type DraftPanelProps = Omit<DraftEditorProps, 'draft'> & {
  scope: ReferenceScope
  draft: StudioDraft | null
  onSelectDraft: (draftId: string) => void
}

export function StudioDraftPanel({ scope, onSelectDraft, draft, ...editor }: DraftPanelProps) {
  const { book, base, busy, canWrite, run } = editor
  if (!book.drafts.length) return null
  return (
    <section
      aria-label="配音与选镜"
      className={styles.panel}
      id="draft"
      tabIndex={-1}
      data-testid="book-studio-drafts-panel"
    >
      <div className={styles.cardHead}>
        {book.drafts.length > 1 || !draft ? (
          <DraftTabs drafts={book.drafts} activeId={draft?.id ?? null} onSelect={onSelectDraft} />
        ) : (
          <h2>配音与选镜</h2>
        )}
        {draft && (
          <StudioReferences
            key={draft.id}
            scope={scope}
            base={base}
            bookId={book.id}
            draft={draft}
            disabled={!canWrite || busy !== null}
            run={run}
          />
        )}
      </div>
      {draft && <DraftEditor {...editor} draft={draft} />}
    </section>
  )
}
