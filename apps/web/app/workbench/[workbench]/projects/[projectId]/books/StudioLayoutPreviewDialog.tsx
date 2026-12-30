'use client'

import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import type { StudioLayout } from '../../../../../../lib/book-studio-client.ts'
import styles from './preview.module.css'

type DialogProps = {
  layouts: StudioLayout[]
  option: number
  onOptionChange: (option: number) => void
  onClose: () => void
}

type LayoutPreviewInfoProps = {
  layout: StudioLayout
  index: number
  count: number
  closeRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onMove: (delta: number) => void
}

type DialogKeyboardContext = {
  layouts: StudioLayout[]
  index: number
  onOptionChange: (option: number) => void
  onClose: () => void
  dialog: HTMLElement | null
}

function moveLayout(
  layouts: StudioLayout[],
  index: number,
  delta: number,
  onOptionChange: (option: number) => void,
): void {
  if (layouts.length === 0) return
  const next = (index + delta + layouts.length) % layouts.length
  onOptionChange(layouts[next]!.option)
}

function focusableButtons(dialog: HTMLElement | null): HTMLElement[] {
  return [...(dialog?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])]
}

function trapDialogFocus(event: ReactKeyboardEvent<HTMLElement>, dialog: HTMLElement | null): void {
  if (event.key !== 'Tab') return
  const focusable = focusableButtons(dialog)
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable.at(-1)!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function handleNavigationKey(
  event: ReactKeyboardEvent<HTMLElement>,
  layouts: StudioLayout[],
  index: number,
  onOptionChange: (option: number) => void,
  onClose: () => void,
): boolean {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    onClose()
    return true
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    moveLayout(layouts, index, -1, onOptionChange)
    return true
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault()
    moveLayout(layouts, index, 1, onOptionChange)
    return true
  }
  return false
}

function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLElement>, context: DialogKeyboardContext): void {
  const { layouts, index, onOptionChange, onClose, dialog } = context
  if (handleNavigationKey(event, layouts, index, onOptionChange, onClose)) return
  trapDialogFocus(event, dialog)
}

function LayoutPreviewStage({ layout }: { layout: StudioLayout }) {
  return (
    <div className={styles.lightboxStage}>
      {layout.previewUrl ? (
        <img
          data-testid="book-studio-layout-lightbox-image"
          src={layout.previewUrl}
          alt={`${layout.label}大图预览`}
        />
      ) : (
        <div className={styles.previewFallback}>暂无预览图</div>
      )}
    </div>
  )
}

function LayoutPreviewSwatches({ layout }: { layout: StudioLayout }) {
  return (
    <div className={styles.swatches} aria-label={`${layout.label}配色`}>
      <span style={{ background: layout.palette.bg }} title="背景" />
      <span style={{ background: layout.palette.ink }} title="正文" />
      <span style={{ background: layout.palette.accent }} title="强调" />
      <span style={{ background: layout.palette.paper }} title="卡片" />
    </div>
  )
}

function LayoutPreviewInfo({ layout, index, count, closeRef, onClose, onMove }: LayoutPreviewInfoProps) {
  return (
    <div className={styles.lightboxInfo}>
      <div className={styles.lightboxHead}>
        <div>
          <span className={styles.lightboxEyebrow}>三套排版对照</span>
          <h2 id="studio-layout-lightbox-title">{layout.label}</h2>
        </div>
        <button
          ref={closeRef}
          type="button"
          className="os-button os-button--secondary"
          data-testid="book-studio-layout-lightbox-close"
          onClick={onClose}
        >
          关闭
        </button>
      </div>
      <p className={styles.lightboxMeta}>
        方案 {index + 1} / {count} · 使用 ← / → 切换，Esc 返回稿件
      </p>
      <LayoutPreviewSwatches layout={layout} />
      <div className={styles.lightboxControls}>
        <button
          type="button"
          className="os-button os-button--secondary"
          data-testid="book-studio-layout-lightbox-prev"
          disabled={count < 2}
          onClick={() => onMove(-1)}
        >
          ← 上一套
        </button>
        <button
          type="button"
          className="os-button os-button--secondary"
          data-testid="book-studio-layout-lightbox-next"
          disabled={count < 2}
          onClick={() => onMove(1)}
        >
          下一套 →
        </button>
      </div>
    </div>
  )
}

export function StudioLayoutPreviewDialog({ layouts, option, onOptionChange, onClose }: DialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const index = layouts.findIndex((layout) => layout.option === option)
  const layout = layouts[index]

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  if (!layout) return null

  const move = (delta: number): void => moveLayout(layouts, index, delta, onOptionChange)
  return (
    <div
      className={styles.lightboxBackdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className={styles.lightboxDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="studio-layout-lightbox-title"
        tabIndex={-1}
        data-testid="book-studio-layout-lightbox"
        onKeyDown={(event) =>
          handleDialogKeyDown(event, {
            layouts,
            index,
            onOptionChange,
            onClose,
            dialog: dialogRef.current,
          })
        }
      >
        <LayoutPreviewStage layout={layout} />
        <LayoutPreviewInfo
          layout={layout}
          index={index}
          count={layouts.length}
          closeRef={closeRef}
          onClose={onClose}
          onMove={move}
        />
      </section>
    </div>
  )
}
