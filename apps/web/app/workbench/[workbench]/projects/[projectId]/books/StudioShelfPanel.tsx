'use client'

import type { StudioBookDetail, StudioBookSummary } from '../../../../../../lib/book-studio-client.ts'
import { shelfCards } from './book-studio-format.ts'
import shelf from './shelf.module.css'
import styles from './book-studio.module.css'

function BookSummary({ book }: { book: StudioBookDetail }) {
  return (
    <div id="book-pages" tabIndex={-1} className={styles.bookMeta} data-testid="book-studio-book">
      <div className={shelf.metadata}>
        <h3 data-testid="book-studio-book-title">{book.title}</h3>
        <p className={styles.hint}>
          {book.author || '未知作者'} · {book.pageCount} 页 · 版本 {book.version} · 原文件 {book.originalName}
        </p>
      </div>
      <details className={shelf.pages} key={book.id} open={book.drafts.length === 0}>
        <summary>书页摘录</summary>
        <div className={styles.pageGrid}>
          {book.pages.map((page) => (
            <article
              key={page.page}
              className={styles.pageCard}
              data-testid="book-studio-page"
              data-page={page.page}
            >
              <strong>第 {page.page} 页</strong>
              <p>{page.excerpt || '（该页未提取到文字）'}</p>
            </article>
          ))}
        </div>
      </details>
    </div>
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
    <div className={shelf.covers}>
      {books.map((entry) => (
        <button
          type="button"
          key={entry.id}
          aria-label={'打开图书 ' + entry.label}
          aria-pressed={bookId === entry.id}
          disabled={busy !== null}
          onClick={() => {
            if (bookId === entry.id) document.getElementById('book-pages')?.focus()
            else onSelectBook(entry.id)
          }}
        >
          <span className={shelf.binding}>
            <strong>{entry.title}</strong>
            <small>{entry.author}</small>
          </span>
          <span className={shelf.caption}>{entry.label}</span>
          {entry.distinction && <small className={shelf.distinction}>{entry.distinction}</small>}
          {entry.imported && <small>{entry.imported}</small>}
          <small>
            {entry.pageCount} 页 · 版本 {entry.version}
          </small>
        </button>
      ))}
    </div>
  )
}

function ShelfToolbar({
  books,
  bookId,
  busy,
  canWrite,
  onSelectBook,
  onUploadPdf,
  loading,
}: ShelfControls & { loading: boolean }) {
  if (!canWrite && !books.length) return null
  return (
    <div className={shelf.toolbar}>
      <label className={styles.field}>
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
          <option value="">
            {loading && !books.length ? '正在加载…' : books.length === 0 ? '书架暂无图书' : '请选择图书'}
          </option>
          {books.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      {canWrite ? (
        <label className={shelf.importPdf}>
          <span>＋ 导入 PDF</span>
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
      ) : null}
    </div>
  )
}

export function StudioShelfPanel({
  books,
  book,
  loading,
  busy,
  canWrite,
  onSelectBook,
  onUploadPdf,
}: {
  books: StudioBookSummary[]
  book: StudioBookDetail | null
  loading: boolean
  busy: string | null
  canWrite: boolean
  onSelectBook: (bookId: string) => void
  onUploadPdf: (file: File) => void
}) {
  const cards = shelfCards(books)
  const bookId = book?.id ?? ''
  return (
    <section
      className={shelf.library}
      data-editing={Boolean(book?.drafts.length)}
      id="shelf"
      tabIndex={-1}
      data-testid="book-studio-shelf-panel"
    >
      <div className={shelf.heading}>
        <h2>
          {book ? '已导入' : '书架'} {!loading && <small>{books.length} 本</small>}
        </h2>
        <ShelfToolbar
          loading={loading}
          books={cards}
          bookId={bookId}
          busy={busy}
          canWrite={canWrite}
          onSelectBook={onSelectBook}
          onUploadPdf={onUploadPdf}
        />
      </div>
      <div className={shelf.spread}>
        <BookCovers books={cards} bookId={bookId} busy={busy} onSelectBook={onSelectBook} />
        {book ? (
          <BookSummary book={book} />
        ) : !loading && books.length === 0 ? (
          <p className={styles.note} data-testid="book-studio-empty">
            {canWrite ? '导入含文字的 PDF，开始选稿。' : '书架暂无图书。'}
          </p>
        ) : null}
      </div>
    </section>
  )
}
