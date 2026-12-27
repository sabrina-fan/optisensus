'use client'

import {
  generateStudioIdeas,
  selectStudioIdea,
  type StudioBookDetail,
  type StudioIdea,
} from '../../../../../../lib/book-studio-client.ts'
import { StudioIdeaReferences } from './StudioIdeaReferences.tsx'
import type { ReferenceScope } from './StudioReferences.tsx'
import { categoryLabel } from './book-studio-format.ts'
import type { StudioRun } from './useBookStudio.ts'
import styles from './book-studio.module.css'

function IdeaCard({
  idea,
  busy,
  canWrite,
  onSelect,
}: {
  idea: StudioIdea
  busy: string | null
  canWrite: boolean
  onSelect: (ideaId: string) => void
}) {
  return (
    <article
      className={styles.ideaCard}
      data-testid="book-studio-idea"
      data-idea-id={idea.id}
      data-generator={idea.generator}
      data-category={idea.category}
    >
      <div className={styles.cardHead}>
        <div>
          <strong>{idea.title}</strong>
          <p className={styles.hint}>
            {idea.generator} · {categoryLabel(idea.category)} · 引用书页{' '}
            {idea.pageRefs.length > 0 ? idea.pageRefs.join('、') : '无'}
          </p>
        </div>
        <span className={styles.badge}>{idea.generator}</span>
      </div>
      <p className={styles.scriptPreview}>{idea.script}</p>
      <p className={styles.hint}>{idea.adaptation}</p>
      <div className={styles.cardFoot}>
        <span className={styles.tags}>
          {idea.tags.map((tag) => (
            <span key={tag} className={styles.tag}>
              {tag}
            </span>
          ))}
        </span>
        <button
          type="button"
          className="os-button os-button--secondary"
          data-testid="book-studio-select-idea"
          data-idea-id={idea.id}
          disabled={busy !== null || !canWrite}
          onClick={() => onSelect(idea.id)}
        >
          按此稿制作
        </button>
      </div>
    </article>
  )
}

function IdeasActions({
  base,
  bookId,
  mode,
  onModeChange,
  busy,
  canWrite,
  run,
}: {
  base: string
  bookId: string
  mode: 'local' | 'ai'
  onModeChange: (mode: 'local' | 'ai') => void
  busy: string | null
  canWrite: boolean
  run: StudioRun
}) {
  const generate = (): void => {
    const body =
      mode === 'ai'
        ? {
            mode: 'ai' as const,
            profileKey: 'book-ideas-default',
            idempotencyKey: `book-ideas-ui-${Date.now()}`,
          }
        : { mode: 'local' as const }
    void run(
      'ideas',
      () => generateStudioIdeas(base, bookId, body),
      mode === 'ai' ? 'AI 稿件已生成。' : '已根据书页生成基础稿。',
    )
  }
  return (
    <div className={styles.actions}>
      <label className={styles.field}>
        <span>出稿方式</span>
        <select
          data-testid="book-studio-ideas-mode"
          value={mode}
          disabled={busy !== null || !canWrite}
          onChange={(event) => onModeChange(event.target.value === 'ai' ? 'ai' : 'local')}
        >
          <option value="local">根据书页生成基础稿</option>
          <option value="ai">AI 按书页扩写</option>
        </select>
      </label>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="book-studio-generate-ideas"
        disabled={busy !== null || !canWrite}
        onClick={generate}
      >
        {busy === 'ideas' ? '生成中…' : '生成稿件'}
      </button>
    </div>
  )
}

type IdeasProps = {
  base: string
  scope: ReferenceScope
  book: StudioBookDetail
  mode: 'local' | 'ai'
  onModeChange: (mode: 'local' | 'ai') => void
  busy: string | null
  canWrite: boolean
  run: StudioRun
}

export function StudioIdeasPanel(props: IdeasProps) {
  const { base, book, mode, onModeChange, busy, canWrite, run } = props
  const select = (ideaId: string): void => {
    void run('select', () => selectStudioIdea(base, book.id, ideaId), '稿件已加入制作草稿。', {
      selectActive: true,
    })
  }
  return (
    <section className={styles.panel} id="ideas" tabIndex={-1} data-testid="book-studio-ideas-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>按书页选稿</p>
          <h2>生成稿件与选择草稿</h2>
          <p className={styles.note}>
            基础稿从第 4 页起筛选足够正文和实操步骤的书页；AI 选稿以书页为依据，可参考本书最近 10 条登记。
          </p>
        </div>
        <IdeasActions
          base={base}
          bookId={book.id}
          mode={mode}
          onModeChange={onModeChange}
          busy={busy}
          canWrite={canWrite}
          run={run}
        />
      </div>
      <StudioIdeaReferences key={book.id} {...props} />
      {book.ideas.length === 0 ? (
        <p className={styles.note} data-testid="book-studio-no-ideas">
          还没有候选稿件，请先生成稿件。
        </p>
      ) : (
        <div className={styles.ideaList}>
          {book.ideas.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} busy={busy} canWrite={canWrite} onSelect={select} />
          ))}
        </div>
      )}
    </section>
  )
}
