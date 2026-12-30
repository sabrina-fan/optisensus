'use client'

import type { ReactNode } from 'react'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import {
  STUDIO_CATEGORIES,
  type StudioBookDetail,
  type StudioDraft,
  type StudioLayout,
} from '../../../../../../lib/book-studio-client.ts'
import { stageLabel } from './book-studio-format.ts'
import { StudioOriginalPageViewer } from './StudioOriginalPageViewer.tsx'
import styles from './book-studio.module.css'
import copyStyles from './manuscript.module.css'
import statusStyles from './status.module.css'

function ScriptHeader({
  draft,
  sourcePages,
  openPage,
  onTogglePage,
}: {
  draft: StudioDraft
  sourcePages: number[]
  openPage: number | null
  onTogglePage: (page: number, trigger: HTMLButtonElement) => void
}) {
  return (
    <div className={styles.scriptHeader}>
      <label className={copyStyles.manuscript}>
        <input
          aria-label="标题"
          data-testid="book-studio-title-input"
          value={draft.title}
          readOnly
          aria-readonly="true"
        />
      </label>
      <div className={styles.scriptMetaRow}>
        <p className={styles.hint}>
          当前修订 v{draft.revision} · {stageLabel(draft.stage)} · 引用书页{' '}
          {draft.pageRefs.length > 0 ? draft.pageRefs.join('、') : '无'}
        </p>
        {sourcePages.length > 0 ? (
          <div className={styles.sourcePageActions} aria-label="稿件引用原页">
            {sourcePages.map((page) => (
              <button
                key={page}
                type="button"
                className={styles.sourcePageButton}
                data-testid="book-studio-open-source-page"
                data-page={page}
                aria-expanded={openPage === page}
                aria-controls="studio-source-page"
                aria-label={`查看第 ${page} 页原图`}
                title={`查看第 ${page} 页原图`}
                onClick={(event: ReactMouseEvent<HTMLButtonElement>) =>
                  onTogglePage(page, event.currentTarget)
                }
              >
                原页 {page}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

type ScriptFieldsProps = {
  script: string
  onScriptChange: (value: string) => void
  category: string
  onCategoryChange: (value: string) => void
  canWrite: boolean
  busy: string | null
  onSave: () => void
  previewLayout: StudioLayout | null
  onOpenPreview: (option: number) => void
  statusChips: ReactNode
}

type ScriptEditorRowProps = Pick<
  ScriptFieldsProps,
  'script' | 'onScriptChange' | 'canWrite' | 'busy' | 'previewLayout' | 'onOpenPreview'
>

function ScriptEditorRow({
  script,
  onScriptChange,
  canWrite,
  busy,
  previewLayout,
  onOpenPreview,
}: ScriptEditorRowProps) {
  return (
    <div className={styles.scriptEditorRow}>
      <label className={`${copyStyles.manuscript} ${styles.scriptField}`}>
        <textarea
          id="studio-script"
          aria-label="口播文案"
          data-testid="book-studio-script-input"
          rows={6}
          value={script}
          disabled={!canWrite || busy !== null}
          onChange={(event) => onScriptChange(event.target.value)}
        />
      </label>
      {previewLayout?.previewUrl ? (
        <figure className={styles.quickPreview} data-testid="book-studio-quick-preview">
          <button
            type="button"
            className={styles.quickPreviewButton}
            aria-label={`放大查看${previewLayout.label}预览`}
            onClick={() => onOpenPreview(previewLayout.option)}
          >
            <img
              src={previewLayout.previewUrl}
              alt={`当前排版画面：${previewLayout.label}`}
              data-option={previewLayout.option}
            />
            <span aria-hidden="true">放大</span>
          </button>
          <figcaption>{previewLayout.label} · 放大</figcaption>
        </figure>
      ) : null}
    </div>
  )
}

function ScriptFooter({
  category,
  onCategoryChange,
  canWrite,
  busy,
  onSave,
}: Pick<ScriptFieldsProps, 'category' | 'onCategoryChange' | 'canWrite' | 'busy' | 'onSave'>) {
  return (
    <div className={styles.scriptFooter}>
      <label className={`${styles.field} ${styles.categoryField}`}>
        <span>分类</span>
        <select
          data-testid="book-studio-category-select"
          value={category}
          disabled={!canWrite || busy !== null}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          {STUDIO_CATEGORIES.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      {canWrite && (
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="book-studio-save-draft"
          disabled={busy !== null || !canWrite}
          onClick={onSave}
        >
          {busy === 'save' ? '保存中…' : '保存文案'}
        </button>
      )}
    </div>
  )
}

function ScriptFields(props: ScriptFieldsProps) {
  const { script, onScriptChange, category, onCategoryChange, canWrite, busy, onSave } = props
  const { previewLayout, onOpenPreview, statusChips } = props
  return (
    <>
      <ScriptEditorRow
        script={script}
        onScriptChange={onScriptChange}
        canWrite={canWrite}
        busy={busy}
        previewLayout={previewLayout}
        onOpenPreview={onOpenPreview}
      />
      <ScriptFooter
        category={category}
        onCategoryChange={onCategoryChange}
        canWrite={canWrite}
        busy={busy}
        onSave={onSave}
      />
      <div className={styles.scriptStatus} data-testid="book-studio-draft-status">
        {statusChips}
      </div>
    </>
  )
}

type ScriptPanelProps = {
  draft: StudioDraft
  base: string
  book: StudioBookDetail
  script: string
  onScriptChange: (value: string) => void
  category: string
  onCategoryChange: (value: string) => void
  canWrite: boolean
  busy: string | null
  onSave: () => void
  previewLayout: StudioLayout | null
  onOpenPreview: (option: number) => void
  statusChips: ReactNode
}

function useScriptSourcePages(book: StudioBookDetail, draft: StudioDraft) {
  const [openPage, setOpenPage] = useState<number | null>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const validPages = new Set(book.pages.map((entry) => entry.page))
  const sourcePages = [
    ...new Set(
      [...draft.pageRefs, ...draft.scenes.map((scene) => scene.page)].filter((page) => validPages.has(page)),
    ),
  ].sort((a, b) => a - b)
  const fallbackPage = book.pages[0]?.page
  const visiblePages = sourcePages.length > 0 ? sourcePages : fallbackPage === undefined ? [] : [fallbackPage]
  const activePage = openPage === null ? null : (book.pages.find((entry) => entry.page === openPage) ?? null)
  useEffect(() => {
    if (openPage !== null || returnFocus.current === null) return
    const trigger = returnFocus.current
    returnFocus.current = null
    trigger.focus()
  }, [openPage])
  const togglePage = (page: number, trigger: HTMLButtonElement): void => {
    if (openPage === page) {
      setOpenPage(null)
      return
    }
    returnFocus.current = trigger
    setOpenPage(page)
  }
  return { openPage, visiblePages, activePage, togglePage, closePage: () => setOpenPage(null) }
}

function ScriptNotices({ canWrite, alignmentNotice }: { canWrite: boolean; alignmentNotice: string | null }) {
  return (
    <>
      {canWrite ? (
        <p className={styles.hint}>改稿或更换配音后需重新对齐和确认排版，原音频与历史成片保留。</p>
      ) : null}
      {alignmentNotice ? (
        <p className={statusStyles.warning} data-testid="book-studio-alignment-notice" role="status">
          {alignmentNotice}
        </p>
      ) : null}
    </>
  )
}

export function ScriptPanel({
  draft,
  base,
  book,
  script,
  onScriptChange,
  category,
  onCategoryChange,
  canWrite,
  busy,
  onSave,
  previewLayout,
  onOpenPreview,
  statusChips,
}: ScriptPanelProps) {
  const pages = useScriptSourcePages(book, draft)

  return (
    <div className={`${styles.subPanel} ${styles.scriptSurface}`} data-testid="book-studio-script-panel">
      <ScriptHeader
        draft={draft}
        sourcePages={pages.visiblePages}
        openPage={pages.openPage}
        onTogglePage={pages.togglePage}
      />
      <ScriptFields
        script={script}
        onScriptChange={onScriptChange}
        category={category}
        onCategoryChange={onCategoryChange}
        canWrite={canWrite}
        busy={busy}
        onSave={onSave}
        previewLayout={previewLayout}
        onOpenPreview={onOpenPreview}
        statusChips={statusChips}
      />
      {pages.activePage ? (
        <StudioOriginalPageViewer
          key={`${book.id}:${book.version}:${pages.activePage.page}`}
          base={base}
          bookId={book.id}
          bookTitle={book.title}
          bookVersion={book.version}
          page={pages.activePage}
          onBack={pages.closePage}
        />
      ) : null}
      <ScriptNotices canWrite={canWrite} alignmentNotice={draft.alignmentNotice} />
    </div>
  )
}
