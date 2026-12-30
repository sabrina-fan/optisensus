'use client'

import { useRef, useState, type ReactNode } from 'react'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { editingActionsFor, productionActionsFor } from './book-studio-actions.ts'
import { canPublishDraft, chosenLayoutOf, isLayoutStale } from './book-studio-format.ts'
import { StudioCitations } from './StudioCitations.tsx'
import { StudioReferences, type ReferenceScope } from './StudioReferences.tsx'
import { AudioPanel } from './StudioAudioPanel.tsx'
import { LayoutPanel } from './StudioLayoutPanel.tsx'
import { StudioLayoutPreviewDialog } from './StudioLayoutPreviewDialog.tsx'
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
          title={entry.title || '未命名草稿'}
          onClick={() => onSelect(entry.id)}
        >
          {entry.title || '未命名草稿'}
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
  toolbarStart: ReactNode
  toolbarEnd: ReactNode
}

type EditingActions = ReturnType<typeof editingActionsFor>
type ProductionActions = ReturnType<typeof productionActionsFor>

type DraftProductionColumnProps = {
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
  onLock: () => void
  onUploadAudio: (file: File) => void
  onOpenPreview: (option: number) => void
}

function DraftScriptColumn({
  base,
  book,
  draft,
  busy,
  canWrite,
  form,
  editing,
  previewLayout,
  onOpenPreview,
  statusChips,
}: {
  base: string
  book: StudioBookDetail
  draft: StudioDraft
  busy: string | null
  canWrite: boolean
  form: EditorForm
  editing: EditingActions
  previewLayout: ReturnType<typeof chosenLayoutOf>
  onOpenPreview: (option: number) => void
  statusChips: ReactNode
}) {
  return (
    <div className={styles.column}>
      <ScriptPanel
        key={`${book.id}:${draft.id}`}
        base={base}
        book={book}
        draft={draft}
        script={form.script}
        onScriptChange={form.setScript}
        category={form.category}
        onCategoryChange={form.setCategory}
        canWrite={canWrite}
        busy={busy}
        onSave={editing.save}
        previewLayout={previewLayout}
        onOpenPreview={onOpenPreview}
        statusChips={statusChips}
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
  onLock,
  onUploadAudio,
  onOpenPreview,
}: DraftProductionColumnProps) {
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
        onOpenPreview={onOpenPreview}
      />
      <AudioPanel
        draft={draft}
        busy={busy}
        canWrite={canWrite}
        onUploadAudio={onUploadAudio}
        onLock={onLock}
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

function draftEditorValues(
  base: string,
  book: StudioBookDetail,
  draft: StudioDraft,
  form: EditorForm,
  run: StudioRun,
) {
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
  const previewLayout =
    chosenLayout ??
    (draft.approved ? chosenLayoutOf(draft, draft.approved.option) : null) ??
    draft.layouts[0] ??
    null
  return { editing, production, layoutStale, canPublish, chosenLayout, previewLayout }
}

function useDraftPreviewDialog() {
  const [option, setOption] = useState<number | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const open = (next: number): void => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setOption(next)
  }
  const close = (): void => {
    setOption(null)
    requestAnimationFrame(() => returnFocus.current?.focus())
  }
  return { option, setOption, open, close }
}

function DraftStatusChips({ draft, layoutStale }: { draft: StudioDraft; layoutStale: boolean }) {
  const lockReady = Boolean(draft.locked && !layoutStale)
  const approvedReady = Boolean(draft.approved && !layoutStale && draft.approved.revision === draft.revision)
  return (
    <>
      <span className={styles.statusChip} data-tone={lockReady ? 'success' : 'pending'}>
        {lockReady ? '输入已锁定' : '输入待锁定'}
      </span>
      <span className={styles.statusChip} data-tone={approvedReady ? 'success' : 'pending'}>
        {approvedReady ? '排版已确认' : '排版待确认'}
      </span>
      <span className={styles.statusChip} data-tone={draft.exports.length ? 'success' : 'pending'}>
        {draft.exports.length ? `${draft.exports.length} 条成片` : '尚未出片'}
      </span>
    </>
  )
}

type DraftEditorSurfaceProps = {
  base: string
  book: StudioBookDetail
  draft: StudioDraft
  busy: string | null
  canWrite: boolean
  form: EditorForm
  toolbarStart: ReactNode
  toolbarEnd: ReactNode
  preview: ReturnType<typeof useDraftPreviewDialog>
  values: ReturnType<typeof draftEditorValues>
}

function DraftEditorSurface(props: DraftEditorSurfaceProps) {
  const { base, book, draft, busy, canWrite, form, toolbarStart, toolbarEnd, preview, values } = props
  const { editing, production, layoutStale, canPublish, chosenLayout, previewLayout } = values
  return (
    <>
      <StudioCitations book={book} source={draft} />
      <WorkspaceLayout
        variant="editor"
        label="选镜与出片"
        rootProps={{ className: styles.editorLayout }}
        toolbar={
          <div className={styles.draftToolbar} data-testid="book-studio-draft-toolbar">
            {toolbarStart}
            {toolbarEnd}
          </div>
        }
        tools={{
          label: '文案与配音',
          placement: 'before',
          children: (
            <DraftScriptColumn
              base={base}
              book={book}
              draft={draft}
              busy={busy}
              canWrite={canWrite}
              form={form}
              editing={editing}
              previewLayout={previewLayout}
              onOpenPreview={preview.open}
              statusChips={<DraftStatusChips draft={draft} layoutStale={layoutStale} />}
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
          onLock={production.lock}
          onUploadAudio={editing.uploadAudio}
          onOpenPreview={preview.open}
        />
      </WorkspaceLayout>
    </>
  )
}

function DraftEditor(props: DraftEditorProps) {
  const { base, book, draft, busy, canWrite, run, form, toolbarStart, toolbarEnd } = props
  const preview = useDraftPreviewDialog()
  const values = draftEditorValues(base, book, draft, form, run)
  return (
    <div
      className={copyStyles.draftBody}
      data-testid="book-studio-draft"
      data-draft-id={draft.id}
      data-revision={draft.revision}
      data-stage={draft.stage}
    >
      <DraftEditorSurface
        base={base}
        book={book}
        draft={draft}
        busy={busy}
        canWrite={canWrite}
        form={form}
        toolbarStart={toolbarStart}
        toolbarEnd={toolbarEnd}
        preview={preview}
        values={values}
      />
      {preview.option !== null ? (
        <StudioLayoutPreviewDialog
          layouts={draft.layouts}
          option={preview.option}
          onOptionChange={preview.setOption}
          onClose={preview.close}
        />
      ) : null}
    </div>
  )
}

type DraftPanelProps = Omit<DraftEditorProps, 'draft' | 'toolbarStart' | 'toolbarEnd'> & {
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
      className={`${styles.panel} ${styles.draftPanel}`}
      id="draft"
      tabIndex={-1}
      data-testid="book-studio-drafts-panel"
    >
      {draft ? (
        <DraftEditor
          {...editor}
          draft={draft}
          toolbarStart={
            book.drafts.length > 1 ? (
              <DraftTabs drafts={book.drafts} activeId={draft.id} onSelect={onSelectDraft} />
            ) : null
          }
          toolbarEnd={
            <StudioReferences
              key={draft.id}
              scope={scope}
              base={base}
              bookId={book.id}
              draft={draft}
              disabled={!canWrite || busy !== null}
              run={run}
            />
          }
        />
      ) : null}
    </section>
  )
}
