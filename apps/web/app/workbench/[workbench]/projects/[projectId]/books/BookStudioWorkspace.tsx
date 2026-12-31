'use client'

import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'
import { useMemo } from 'react'
import { bookStudioBasePath } from '../../../../../../lib/book-studio-client.ts'
import { StudioCreationPanel } from './StudioCreationPanel.tsx'
import { StudioDraftPanel } from './StudioDraftPanel.tsx'
import { StudioIdeasPanel } from './StudioIdeasPanel.tsx'
import { StudioBookSettings } from './StudioBookSettings.tsx'
import { StudioOverview } from './StudioOverview.tsx'
import { StudioBookSwitcher, StudioShelfPanel } from './StudioShelfPanel.tsx'
import { StudioStatusMessages } from './StudioStatusMessages.tsx'
import { useBookStudio } from './useBookStudio.ts'
import styles from './book-studio.module.css'

type ContentProps = { base: string; canWrite: boolean; scope: { workspaceId: string; projectId: string } }
function StudioResources({ scope }: Pick<ContentProps, 'scope'>) {
  return (
    <>
      <CyBundlePicker kind="cy-sound" {...scope} />
      <CyBundlePicker kind="cy-guide" workspaceId={scope.workspaceId} />
    </>
  )
}
function BookShelf({ state, canWrite }: { state: ReturnType<typeof useBookStudio>; canWrite: boolean }) {
  const { shelf, uploadPdf } = state
  return (
    <StudioShelfPanel
      books={shelf.books}
      book={shelf.book}
      settings={
        shelf.book && (
          <StudioBookSettings
            key={shelf.book.id}
            book={shelf.book}
            canWrite={canWrite}
            shelf={shelf}
            run={state.run}
          />
        )
      }
      loading={shelf.loading}
      busy={shelf.busy}
      canWrite={canWrite}
      onSelectBook={(bookId) => void shelf.loadBook(bookId, 'book')}
      onUploadPdf={(file) => void uploadPdf(file)}
    />
  )
}

type StudioPanelsProps = {
  base: string
  canWrite: boolean
  scope: ContentProps['scope']
  state: ReturnType<typeof useBookStudio>
}

function StudioProjectPanels({ base, canWrite, scope, state }: StudioPanelsProps) {
  const { shelf, form, run, selectDraft } = state
  if (!shelf.book) return null
  return (
    <>
      <StudioDraftPanel
        scope={scope}
        base={base}
        book={shelf.book}
        draft={form.draft}
        busy={shelf.busy}
        canWrite={canWrite}
        run={run}
        form={form}
        onSelectDraft={selectDraft}
      />
      <StudioIdeasPanel
        scope={scope}
        base={base}
        book={shelf.book}
        mode={shelf.mode}
        onModeChange={shelf.setMode}
        busy={shelf.busy}
        canWrite={canWrite}
        run={run}
      />
      <StudioCreationPanel
        projectId={scope.projectId}
        key={shelf.book.id}
        workspaceId={scope.workspaceId}
        base={base}
        book={shelf.book}
        draft={form.draft}
        canWrite={canWrite}
        onApplyBook={shelf.applyBook}
      />
    </>
  )
}

function BookStudioContent({ base, canWrite, scope }: ContentProps) {
  const state = useBookStudio(base, canWrite)
  const { shelf, form } = state
  return (
    <div
      className={styles.page}
      data-testid="book-studio-workspace"
      data-can-write={String(canWrite)}
      data-busy={shelf.busy ?? ''}
    >
      <StudioStatusMessages
        loading={shelf.loading}
        error={shelf.error}
        notice={shelf.notice}
        canWrite={canWrite}
      />
      <StudioOverview
        book={shelf.book}
        draft={form.draft}
        canWrite={canWrite}
        bookSwitcher={
          <StudioBookSwitcher
            books={shelf.books}
            bookId={shelf.book?.id ?? ''}
            loading={shelf.loading}
            busy={shelf.busy}
            onSelectBook={(bookId) => void shelf.loadBook(bookId, 'book')}
          />
        }
        shelf={<BookShelf state={state} canWrite={canWrite} />}
      />
      <StudioProjectPanels base={base} canWrite={canWrite} scope={scope} state={state} />
      <StudioResources scope={scope} />
    </div>
  )
}

export function BookStudioWorkspace({
  workspaceId,
  projectId,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const scope = useMemo(() => ({ workspaceId, projectId }), [workspaceId, projectId])
  const base = useMemo(() => bookStudioBasePath(workspaceId), [workspaceId])
  return <BookStudioContent scope={scope} key={base + projectId} base={base} canWrite={canWrite} />
}
