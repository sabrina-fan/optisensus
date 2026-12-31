'use client'

import type { ReactNode } from 'react'
import type { StudioBookDetail, StudioBookSummary } from '../../../../../../lib/book-studio-client.ts'
import { shelfCards } from './book-studio-format.ts'
import shelf from './shelf.module.css'

type SwitcherProps = {
  books: StudioBookSummary[]
  bookId: string
  loading: boolean
  busy: string | null
  onSelectBook: (bookId: string) => void
}

export function StudioBookSwitcher({ books, bookId, loading, busy, onSelectBook }: SwitcherProps) {
  const cards = shelfCards(books)
  return (
    <label className={shelf.switcher} title="切换当前图书">
      <span aria-hidden="true">{cards.length > 0 ? '换书' : '选书'}</span>
      <select
        aria-label="当前图书"
        data-testid="book-studio-book-select"
        value={bookId}
        disabled={busy !== null}
        onChange={(event) => {
          const nextId = event.target.value
          if (nextId) onSelectBook(nextId)
        }}
      >
        <option value="">{loading && !cards.length ? '正在加载…' : '请选择图书'}</option>
        {cards.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>
    </label>
  )
}

type ShelfControls = {
  books: ReturnType<typeof shelfCards>
  bookId: string
  busy: string | null
  canWrite: boolean
  onSelectBook: (bookId: string) => void
  onUploadPdf: (file: File) => void
}

function BookCovers({
  books,
  bookId,
  busy,
  onSelectBook,
}: Pick<ShelfControls, 'books' | 'bookId' | 'busy' | 'onSelectBook'>) {
  return (
    <div className={shelf.covers} aria-label="书架">
      {books.map((entry, index) => (
        <button
          type="button"
          key={entry.id}
          className={entry.distinction ? shelf.namedCopy : undefined}
          aria-label={'打开图书 ' + entry.label}
          title={entry.label}
          aria-pressed={bookId === entry.id}
          disabled={busy !== null}
          onClick={() => {
            if (bookId === entry.id) document.getElementById('book-pages')?.focus()
            else onSelectBook(entry.id)
          }}
        >
          {entry.distinction ? (
            <>
              <span>{entry.title}</span>
              <strong>{entry.distinction}</strong>
            </>
          ) : (
            <span className={shelf.binding} aria-hidden="true">
              <span className={shelf.folio}>{String(index + 1).padStart(2, '0')}</span>
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

function ImportPdf({
  busy,
  canWrite,
  onUploadPdf,
}: Pick<ShelfControls, 'busy' | 'canWrite' | 'onUploadPdf'>) {
  if (!canWrite) return null
  return (
    <label className={shelf.importPdf}>
      <span>导入 PDF</span>
      <input
        type="file"
        accept="application/pdf,.pdf"
        data-testid="book-studio-pdf-input"
        disabled={busy !== null}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onUploadPdf(file)
        }}
      />
    </label>
  )
}

function BookDetail({
  book,
  books,
  busy,
  canWrite,
  onSelectBook,
  settings,
  onUploadPdf,
}: Pick<ShelfControls, 'books' | 'busy' | 'canWrite' | 'onSelectBook' | 'onUploadPdf'> & {
  book: StudioBookDetail
  settings: ReactNode
}) {
  return (
    <details
      id="book-pages"
      tabIndex={-1}
      className={shelf.bookDetail}
      data-testid="book-studio-book"
      open={book.drafts.length === 0}
    >
      <summary>书页摘录</summary>
      <div className={shelf.detailBody}>
        <div className={shelf.drawerActions}>
          <BookCovers books={books} bookId={book.id} busy={busy} onSelectBook={onSelectBook} />
          <ImportPdf busy={busy} canWrite={canWrite} onUploadPdf={onUploadPdf} />
        </div>
        {settings}
        <div className={shelf.metadata}>
          <h3 data-testid="book-studio-book-title">{book.title}</h3>
          <p className={shelf.facts}>
            <span>{book.author || '未知作者'}</span>
            <span>{book.pageCount} 页</span>
            <span>{book.drafts.length} 份稿件</span>
          </p>
          <p className={shelf.original}>原文件 {book.originalName}</p>
        </div>
        <div className={shelf.pageGrid}>
          {book.pages.map((page) => (
            <article
              key={page.page}
              className={shelf.pageCard}
              data-testid="book-studio-page"
              data-page={page.page}
            >
              <strong>第 {page.page} 页</strong>
              <p>{page.excerpt || '（该页未提取到文字）'}</p>
            </article>
          ))}
        </div>
      </div>
    </details>
  )
}

export function StudioShelfPanel({
  books,
  book,
  loading,
  busy,
  canWrite,
  onSelectBook,
  settings,
  onUploadPdf,
}: {
  books: StudioBookSummary[]
  settings: ReactNode
  book: StudioBookDetail | null
  loading: boolean
  busy: string | null
  canWrite: boolean
  onSelectBook: (bookId: string) => void
  onUploadPdf: (file: File) => void
}) {
  const cards = shelfCards(books)
  return (
    <section
      className={shelf.library}
      data-editing={Boolean(book?.drafts.length)}
      data-empty={String(!book)}
      id="shelf"
      tabIndex={-1}
      data-testid="book-studio-shelf-panel"
    >
      {book ? (
        <BookDetail
          book={book}
          settings={settings}
          books={cards}
          busy={busy}
          canWrite={canWrite}
          onSelectBook={onSelectBook}
          onUploadPdf={onUploadPdf}
        />
      ) : (
        <div className={shelf.emptyRow}>
          {!loading ? (
            <p className={shelf.emptyNote} data-testid="book-studio-empty">
              {canWrite ? '导入含文字的 PDF，开始选稿。' : '书架暂无图书。'}
            </p>
          ) : null}
          <ImportPdf busy={busy} canWrite={canWrite} onUploadPdf={onUploadPdf} />
        </div>
      )}
    </section>
  )
}
