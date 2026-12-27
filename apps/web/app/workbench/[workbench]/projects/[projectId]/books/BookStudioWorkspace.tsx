'use client'

import { CyBundlePicker } from '../../../../gallery/CyBundlePicker.tsx'
import { useMemo } from 'react'
import { bookStudioBasePath } from '../../../../../../lib/book-studio-client.ts'
import { StudioCreationPanel } from './StudioCreationPanel.tsx'
import { StudioDraftPanel } from './StudioDraftPanel.tsx'
import { StudioIdeasPanel } from './StudioIdeasPanel.tsx'
import { StudioShelfPanel } from './StudioShelfPanel.tsx'
import { StudioStatusMessages } from './StudioStatusMessages.tsx'
import { useBookStudio } from './useBookStudio.ts'
import projectStyles from '../../../../cy-start/project.module.css'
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
function BookSteps({ hasBook, hasDraft }: { hasBook: boolean; hasDraft: boolean }) {
  return (
    <nav aria-label="图书工作室" className={projectStyles.steps}>
      <a href="#shelf">书架</a>
      {hasBook && (
        <>
          <a href="#ideas">选题与稿件</a>
          <a href="#draft">配音与选镜</a>
          <a href="#queue">批量队列</a>
          {hasDraft && <a href="#films">图书出片历史</a>}
        </>
      )}
    </nav>
  )
}

function BookShelf({ state, canWrite }: { state: ReturnType<typeof useBookStudio>; canWrite: boolean }) {
  const { shelf, form, uploadPdf } = state
  return (
    <>
      <StudioStatusMessages
        loading={shelf.loading}
        error={shelf.error}
        notice={shelf.notice}
        canWrite={canWrite}
      />
      <BookSteps hasBook={Boolean(shelf.book)} hasDraft={Boolean(form.draft)} />
      <StudioShelfPanel
        books={shelf.books}
        book={shelf.book}
        loading={shelf.loading}
        busy={shelf.busy}
        canWrite={canWrite}
        onSelectBook={(bookId) => void shelf.loadBook(bookId, 'book')}
        onUploadPdf={(file) => void uploadPdf(file)}
      />
    </>
  )
}

function BookStudioContent({ base, canWrite, scope }: ContentProps) {
  const state = useBookStudio(base, canWrite)
  const { shelf, form, run, selectDraft } = state
  return (
    <div
      className={styles.page}
      data-testid="book-studio-workspace"
      data-can-write={String(canWrite)}
      data-busy={shelf.busy ?? ''}
    >
      <BookShelf state={state} canWrite={canWrite} />
      {shelf.book ? (
        <>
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
          <StudioCreationPanel
            base={base}
            book={shelf.book}
            draft={form.draft}
            canWrite={canWrite}
            onApplyBook={shelf.applyBook}
          />
        </>
      ) : null}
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
