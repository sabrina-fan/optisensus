'use client'
import { StudioBatchControls } from './StudioBatchControls.tsx'
import { soundProfileLabel } from '../../../../../../lib/sound-model.ts'
import { useLayoutEffect, useRef } from 'react'
import type { CreationCatalog } from '../../../../../../lib/book-studio-creation-client.ts'
import type { CreationBatchController } from './useStudioCreation.ts'
import { styleLabelOf } from './studio-creation-model.ts'
import styles from './book-studio.module.css'
import batchStyles from './batch.module.css'

function Rotation({
  request,
  index,
  catalog,
}: {
  request: Record<string, unknown>
  index: number
  catalog: CreationCatalog
}) {
  const ids = request.styleIds
  if (request.mode !== 'pick' || !Array.isArray(ids) || !ids.length) return null
  const key: unknown = ids[index % ids.length]
  const style = catalog.styles.find((item) => item.id === key)
  return (
    <strong className={batchStyles.rotation}>
      {style ? '本条使用 ' + styleLabelOf(catalog, style.id) : '风格不可用，请移除后重选'}
    </strong>
  )
}

function BatchQueue({
  onRemove,
  batch,
  busy,
  catalog,
}: {
  onRemove: (index: number) => void
  catalog: CreationCatalog
  batch: CreationBatchController
  busy: boolean
}) {
  return (
    <ol className={batchStyles.creationBatchQueue} data-testid="creation-batch-queue">
      {batch.entries.map((entry, index) => (
        <li
          key={entry.key}
          data-testid="creation-batch-item"
          data-index={index + 1}
          data-mode={typeof entry.request.mode === 'string' ? entry.request.mode : ''}
          data-draft-id={entry.draftId}
        >
          <span>
            {index + 1}. {entry.label}{' '}
            {entry.revision !== undefined && <span className={styles.unit}>入队时 v{entry.revision}</span>}
            {(entry.request.soundProfile === 'natural' ||
              entry.request.soundProfile === 'soft' ||
              entry.request.soundProfile === 'off') && (
              <span>
                {' '}
                · 音效{soundProfileLabel(entry.request.soundProfile)}
                {entry.request.soundOnline === true
                  ? catalog.soundCatalog?.fixture
                    ? ' · CC0 协议替身'
                    : catalog.cc0Preview === true
                      ? ' · CC0 离线模拟'
                      : ' · CC0 音效目录'
                  : ''}
              </span>
            )}
            <Rotation catalog={catalog} request={entry.request} index={index} />
          </span>
          <button
            type="button"
            className={styles.smallButton}
            data-testid="creation-batch-remove"
            disabled={busy}
            onClick={() => onRemove(index)}
          >
            移除
          </button>
        </li>
      ))}
    </ol>
  )
}

function BatchControls({
  onClear,
  addRef,
  batch,
  busy,
  locked,
  onAdd,
  onSubmit,
}: {
  onClear: () => void
  addRef: React.Ref<HTMLButtonElement>
  batch: CreationBatchController
  busy: boolean
  locked: boolean
  onAdd: () => void
  onSubmit: () => void
}) {
  return (
    <div className={styles.creationActions}>
      <button
        type="button"
        ref={addRef}
        className="os-button os-button--secondary"
        data-testid="creation-batch-add"
        disabled={locked || batch.entries.length >= 30}
        onClick={onAdd}
      >
        加入批量队列
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="creation-batch-clear"
        disabled={busy || batch.entries.length === 0}
        onClick={onClear}
      >
        清空队列
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="creation-batch-submit"
        disabled={locked || batch.overLimit || batch.entries.length === 0}
        onClick={onSubmit}
      >
        {busy ? '批量处理中…' : '提交批量创作'}
      </button>
    </div>
  )
}

function useQueueFocus(batch: CreationBatchController) {
  const queue = useRef<HTMLElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const next = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (next.current === null) return
    const buttons = queue.current?.querySelectorAll('ol button')
    const adjacent = buttons?.[Math.min(next.current, buttons.length - 1)]
    const fallback = add.current?.disabled ? queue.current : add.current
    next.current = null
    if (adjacent instanceof HTMLButtonElement) adjacent.focus()
    else fallback?.focus()
  }, [batch.entries])
  function remove(index: number) {
    const entry = batch.entries[index]
    if (!entry) return
    next.current = index
    batch.remove(entry.key)
  }
  function clear() {
    next.current = 0
    batch.clear()
  }
  return { queue, add, remove, clear }
}

export function BatchPanel({
  batch,
  catalog,
  busy,
  locked,
  onAdd,
  onSubmit,
}: {
  batch: CreationBatchController
  catalog: CreationCatalog
  busy: boolean
  locked: boolean
  onAdd: () => void
  onSubmit: () => void
}) {
  const { queue, add, remove, clear } = useQueueFocus(batch)
  return (
    <section
      ref={queue}
      id="queue"
      tabIndex={-1}
      aria-labelledby="queue-title"
      className={`${styles.block} ${batchStyles.queue} ${styles.batchQueueCard}`}
      data-testid="creation-batch"
    >
      <div className={`${styles.cardHead} ${batchStyles.batchHead}`}>
        <strong id="queue-title">批量创作（最多 30 条）</strong>
        <span data-testid="creation-batch-count">队列 {batch.entries.length}/30</span>
      </div>
      {batch.entries.length === 0 ? (
        <p className={styles.note} data-testid="creation-batch-empty">
          按当前草稿和风格入队。自由创作需逐条确认。
        </p>
      ) : (
        <BatchQueue onRemove={remove} catalog={catalog} batch={batch} busy={busy} />
      )}
      <StudioBatchControls batch={batch} locked={locked} />
      <BatchControls
        addRef={add}
        onClear={clear}
        batch={batch}
        busy={busy}
        locked={locked}
        onAdd={onAdd}
        onSubmit={onSubmit}
      />
      <label className={styles.checkLine}>
        <input
          type="checkbox"
          data-testid="creation-batch-enroll"
          checked={batch.enroll}
          disabled={busy}
          onChange={(event) => batch.setEnroll(event.target.checked)}
        />
        <span>完成后自动加入工程剪辑（保留成片、摘要与批次顺序）</span>
      </label>
      <p className={styles.hint}>批量共 {catalog.styles.length} 款风格图鉴，指定风格按队列内选择顺序轮换。</p>
    </section>
  )
}
