'use client'

import type { ReactNode } from 'react'
import type { StudioBookDetail, StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { isLayoutStale } from './book-studio-format.ts'
import styles from './book-studio.module.css'

type FlowState = 'done' | 'current' | 'pending'

type FlowStep = {
  id: string
  href: string
  label: string
  name: string
  state: FlowState
}

type NextStep = {
  href: string
  label: string
  hint: string
}

type OverviewIdentityProps = {
  book: StudioBookDetail | null
  canWrite: boolean
}

type OverviewFooterProps = {
  steps: FlowStep[]
  bookSwitcher: ReactNode
  shelf: ReactNode
}

function hasLockedAudio(draft: StudioDraft | null, stale: boolean): boolean {
  if (!draft) return false
  if (!draft.audio || !draft.locked) return false
  return !stale
}

function hasGeneratedLayouts(draft: StudioDraft | null, stale: boolean): boolean {
  return Boolean(draft && draft.layouts.length === 3 && !stale)
}

function hasCurrentApproval(draft: StudioDraft | null, stale: boolean): boolean {
  if (!draft?.approved || stale) return false
  return draft.approved.revision === draft.revision
}

function shelfStep(book: StudioBookDetail | null): FlowStep {
  return { id: 'shelf', href: '#shelf', label: '书架', name: '书架', state: book ? 'done' : 'current' }
}

function ideasStep(book: StudioBookDetail | null, draft: StudioDraft | null): FlowStep {
  return {
    id: 'ideas',
    href: '#ideas',
    label: '稿件',
    name: '选题与稿件',
    state: draft ? 'done' : book ? 'current' : 'pending',
  }
}

function draftStep(state: FlowState): FlowStep {
  return { id: 'draft', href: '#draft', label: '画面', name: '配音与选镜', state }
}

function queueStep(ready: boolean): FlowStep {
  return {
    id: 'queue',
    href: '#queue',
    label: '队列',
    name: '批量队列',
    state: ready ? 'current' : 'pending',
  }
}

function filmsStep(produced: boolean): FlowStep {
  return {
    id: 'films',
    href: '#films',
    label: '成片',
    name: '图书出片历史',
    state: produced ? 'done' : 'pending',
  }
}

function flowSteps(book: StudioBookDetail | null, draft: StudioDraft | null): FlowStep[] {
  const stale = isLayoutStale(draft)
  const audioComplete = hasLockedAudio(draft, stale)
  const layoutsComplete = hasGeneratedLayouts(draft, stale)
  const approvedComplete = hasCurrentApproval(draft, stale)
  const produced = Boolean(draft?.exports.length)
  const draftState: FlowState = approvedComplete && layoutsComplete ? 'done' : draft ? 'current' : 'pending'
  const steps: FlowStep[] = [shelfStep(book), ideasStep(book, draft)]
  if (draft) steps.push(draftStep(draftState))
  steps.push(queueStep(audioComplete && layoutsComplete && !produced))
  if (draft) steps.push(filmsStep(produced))
  return steps
}

function emptyBookNextStep(canWrite: boolean): NextStep {
  return canWrite
    ? {
        href: '#shelf',
        label: '选择或导入图书',
        hint: '选定一本书后，再从书页生成稿件。',
      }
    : {
        href: '#shelf',
        label: '查看书架',
        hint: '当前空间只读，可从书架查看已有内容。',
      }
}

function readonlyNextStep(): NextStep {
  return {
    href: '#queue',
    label: '查看创作与队列',
    hint: '可查看稿件、审批、成片与历史，写操作已锁定。',
  }
}

function nextStepAfterValidation(draft: StudioDraft): NextStep {
  const stale = isLayoutStale(draft)
  if (!draft.locked || stale) {
    return {
      href: '#draft',
      label: draft.locked ? '重新锁定字幕' : '锁定并生成字幕',
      hint: draft.locked ? '文案或配音已变化，请重新生成对齐快照。' : '把文案与配音固化为可复核的输入快照。',
    }
  }
  return nextStepAfterLayouts(draft)
}

function nextStepAfterLayouts(draft: StudioDraft): NextStep {
  if (draft.layouts.length !== 3) {
    return {
      href: '#draft',
      label: '生成三套排版',
      hint: '比较纸感、深色与清爽三套画面，选一套交付。',
    }
  }
  if (!draft.approved || draft.approved.revision !== draft.revision) {
    return {
      href: '#draft',
      label: '选择并确认排版',
      hint: '选定一套排版并确认当前修订，再渲染成片。',
    }
  }
  return nextStepAfterApproval(draft)
}

function nextStepAfterApproval(draft: StudioDraft): NextStep {
  if (draft.exports.length === 0) {
    return {
      href: '#draft',
      label: '渲染当前成片',
      hint: '输入已锁定、排版已确认，可以渲染并试听。',
    }
  }
  return {
    href: '#queue',
    label: '继续批量创作',
    hint: '当前成片已完成，可生成更多风格或继续本书历史。',
  }
}

function nextStepForDraft(draft: StudioDraft | null): NextStep {
  if (!draft) {
    return {
      href: '#ideas',
      label: '生成或选择稿件',
      hint: '从当前图书的书页生成基础稿，选一篇进入制作。',
    }
  }
  if (!draft.audio) {
    return {
      href: '#draft',
      label: '上传配音并锁定',
      hint: '上传完整配音后，锁定文案与逐词字幕。',
    }
  }
  return nextStepAfterValidation(draft)
}

function nextStepOf(book: StudioBookDetail | null, draft: StudioDraft | null, canWrite: boolean): NextStep {
  if (!book) return emptyBookNextStep(canWrite)
  if (!canWrite) {
    return readonlyNextStep()
  }
  return nextStepForDraft(draft)
}

function BookTitle({ title }: { title: string }) {
  const trailingNote = /^(.*?)(（[^（）]+）)$/u.exec(title)
  if (!trailingNote) return title
  return (
    <>
      {trailingNote[1]}
      <span className={styles.overviewTitleTail}>{trailingNote[2]}</span>
    </>
  )
}

function OverviewIdentity({ book, canWrite }: OverviewIdentityProps) {
  return (
    <div className={styles.overviewIdentity}>
      <div className={styles.overviewMetaRow}>
        <span className={styles.eyebrow}>当前图书</span>
        {book ? (
          <span className={styles.overviewMetaText}>
            {book.author || '未知作者'} · {book.pageCount} 页 · {book.drafts.length} 份稿件
          </span>
        ) : (
          <span className={styles.overviewMetaText}>导入 PDF 后从这里进入制作</span>
        )}
      </div>
      <h1 id="studio-overview-title" data-overview-book-title="">
        <BookTitle title={book?.title ?? (canWrite ? '等待选择一本书' : '等待选中图书')} />
      </h1>
    </div>
  )
}

function OverviewNext({ nextStep }: { nextStep: NextStep }) {
  return (
    <div className={styles.overviewNext}>
      <div className={styles.overviewNextCopy}>
        <span className={styles.overviewNextLabel}>下一步</span>
        <p>{nextStep.hint}</p>
      </div>
      <a
        className={`os-button os-button--primary ${styles.overviewNextAction}`}
        data-testid="book-studio-next-step"
        href={nextStep.href}
      >
        {nextStep.label}
      </a>
    </div>
  )
}

function OverviewFooter({ steps, bookSwitcher, shelf }: OverviewFooterProps) {
  return (
    <div className={styles.overviewFooter}>
      <nav className={styles.workNav} aria-label="图书工作室" data-testid="book-studio-work-nav">
        {steps.map((step) => (
          <a
            key={step.id}
            href={step.href}
            aria-label={step.name}
            data-state={step.state}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            {step.label}
          </a>
        ))}
      </nav>
      {bookSwitcher}
      {shelf}
    </div>
  )
}

export function StudioOverview(props: {
  book: StudioBookDetail | null
  draft: StudioDraft | null
  canWrite: boolean
  bookSwitcher: ReactNode
  shelf: ReactNode
}) {
  const { book, draft, canWrite, bookSwitcher, shelf } = props
  const steps = flowSteps(book, draft)
  const nextStep = nextStepOf(book, draft, canWrite)
  return (
    <section
      className={styles.overview}
      id="studio-overview"
      aria-labelledby="studio-overview-title"
      data-testid="book-studio-overview"
    >
      <OverviewIdentity book={book} canWrite={canWrite} />
      <OverviewNext nextStep={nextStep} />
      <OverviewFooter steps={steps} bookSwitcher={bookSwitcher} shelf={shelf} />
    </section>
  )
}
