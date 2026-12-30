'use client'

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import type { StudioBookDetail } from '../../../../../../lib/book-studio-client.ts'
import { loadSourcePageImage } from '../../../../../../lib/book-page-client.ts'
import styles from './book-studio.module.css'

type SourcePage = StudioBookDetail['pages'][number]
type ViewState = { kind: 'loading' } | { kind: 'ready'; url: string } | { kind: 'error'; message: string }
type ViewerProps = {
  base: string
  bookId: string
  bookTitle: string
  bookVersion: number
  page: SourcePage
  onBack: () => void
}

type SourcePageHeaderProps = {
  page: SourcePage
  onBack: () => void
  backRef: RefObject<HTMLButtonElement | null>
}

function useOriginalPageImage(
  base: string,
  bookId: string,
  bookVersion: number,
  pageNumber: number,
  attempt: number,
) {
  const [view, setView] = useState<ViewState>({ kind: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl: string | null = null
    setView({ kind: 'loading' })
    void loadSourcePageImage(base, bookId, pageNumber, controller.signal).then((result) => {
      if (result.kind === 'aborted' || controller.signal.aborted) return
      if (result.kind === 'error') {
        setView(result)
        return
      }
      objectUrl = URL.createObjectURL(result.blob)
      setView({ kind: 'ready', url: objectUrl })
    })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [attempt, base, bookId, bookVersion, pageNumber])
  return { view, setView }
}

function closeOnEscape(event: ReactKeyboardEvent<HTMLElement>, onBack: () => void): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  onBack()
}

function SourcePageHeader({ page, onBack, backRef }: SourcePageHeaderProps) {
  return (
    <div className={styles.sourcePageHead}>
      <div>
        <span className={styles.eyebrow}>原页核对</span>
        <h3 id="studio-source-page-title">第 {page.page} 页原图</h3>
      </div>
      <button
        ref={backRef}
        type="button"
        className={`os-button os-button--secondary ${styles.sourcePageBack}`}
        data-testid="book-studio-source-page-back"
        onClick={onBack}
      >
        返回稿件
      </button>
    </div>
  )
}

function SourcePageLoading({ page }: { page: SourcePage }) {
  return (
    <p className={styles.sourcePageStatus} role="status" data-testid="book-studio-source-page-loading">
      正在加载第 {page.page} 页原图…
    </p>
  )
}

function SourcePageError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className={styles.sourcePageError} role="alert" data-testid="book-studio-source-page-error">
      <strong>原页加载失败</strong>
      <p>{message}</p>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--secondary"
          data-testid="book-studio-source-page-retry"
          onClick={onRetry}
        >
          重试原页
        </button>
      </div>
    </div>
  )
}

function SourcePageReady({
  url,
  bookTitle,
  page,
  onDecodeError,
}: {
  url: string
  bookTitle: string
  page: SourcePage
  onDecodeError: () => void
}) {
  return (
    <figure className={styles.sourcePageFigure}>
      <img
        data-testid="book-studio-source-page-image"
        src={url}
        alt={`${bookTitle} 第 ${page.page} 页原图`}
        onError={onDecodeError}
      />
      <figcaption>
        第 {page.page} 页摘录：{page.excerpt || '（该页未提取到文字）'}
      </figcaption>
    </figure>
  )
}

function SourcePageExcerpt({ page }: { page: SourcePage }) {
  return (
    <p className={styles.sourcePageExcerpt}>
      第 {page.page} 页摘录：{page.excerpt || '（该页未提取到文字）'}
    </p>
  )
}

export function StudioOriginalPageViewer({
  base,
  bookId,
  bookTitle,
  bookVersion,
  page,
  onBack,
}: ViewerProps) {
  const [attempt, setAttempt] = useState(0)
  const { view, setView } = useOriginalPageImage(base, bookId, bookVersion, page.page, attempt)
  const backRef = useRef<HTMLButtonElement>(null)
  const refocusAfterRetry = useRef(false)

  useEffect(() => {
    backRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!refocusAfterRetry.current || view.kind === 'loading') return
    refocusAfterRetry.current = false
    backRef.current?.focus()
  }, [view.kind])

  const retry = (): void => {
    refocusAfterRetry.current = true
    setAttempt((value) => value + 1)
  }

  return (
    <section
      id="studio-source-page"
      className={styles.sourcePageViewer}
      aria-labelledby="studio-source-page-title"
      data-testid="book-studio-source-page"
      data-book-id={bookId}
      data-version={bookVersion}
      data-page={page.page}
      onKeyDown={(event) => closeOnEscape(event, onBack)}
    >
      <SourcePageHeader page={page} onBack={onBack} backRef={backRef} />
      {view.kind === 'loading' ? <SourcePageLoading page={page} /> : null}
      {view.kind === 'error' ? <SourcePageError message={view.message} onRetry={retry} /> : null}
      {view.kind === 'ready' ? (
        <SourcePageReady
          url={view.url}
          bookTitle={bookTitle}
          page={page}
          onDecodeError={() => setView({ kind: 'error', message: 'IMAGE_DECODE_FAILED：原页图片无法解码' })}
        />
      ) : null}
      {view.kind !== 'ready' ? <SourcePageExcerpt page={page} /> : null}
    </section>
  )
}
