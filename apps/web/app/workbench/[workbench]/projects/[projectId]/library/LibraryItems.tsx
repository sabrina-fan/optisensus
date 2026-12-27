'use client'

import { ActionButton } from '@optisensus/ui'
import { useState } from 'react'
import { itemDetail } from '../../../../../../lib/library-format.ts'
import type { LibraryItem, LibraryOptions } from '../../../../../../lib/library-types.ts'
import { LibraryFrame, useVideoVersions } from './LibraryFrame.tsx'
import styles from './library.module.css'

function ItemCard({
  assets,
  item,
  canWrite,
  busy,
  onDelete,
}: {
  assets: ReturnType<typeof useVideoVersions>
  item: LibraryItem
  canWrite: boolean
  busy: boolean
  onDelete: (itemId: string) => void
}) {
  return (
    <article
      className={styles.itemCard}
      data-testid="library-item"
      data-path={item.relativePath}
      data-category={item.category}
      data-purpose={item.purpose}
      data-book-id={item.bookId ?? ''}
      data-corrupt={String(item.corrupt)}
    >
      <div className={styles.itemMain}>
        <LibraryFrame item={item} assets={assets} />
        <span className={styles.itemPath}>{item.relativePath}</span>
        <div className={styles.tagRow}>
          <span className={styles.tag}>{item.categoryLabel}</span>
          <span className={styles.tag}>用途：{item.purposeLabel}</span>
          {item.corrupt ? <span className={styles.corrupt}>损坏 · 自动选镜已排除</span> : null}
        </div>
        {!item.corrupt &&
          item.kind === 'video' &&
          (item.width === null || item.height === null || item.durationMs === null) && (
            <span className={styles.muted}>尺寸或时长未探测完整 · 不参与自动选镜</span>
          )}
        <span className={styles.muted}>{itemDetail(item)}</span>
        <span className={styles.muted}>
          SHA-256 {item.sha256.slice(0, 12)}… · 更新于 {item.updatedAt.replace('T', ' ').slice(0, 19)}
        </span>
      </div>
      {canWrite ? (
        <ActionButton
          label="删除"
          variant="ghost"
          testId="delete-item"
          busy={busy}
          busyLabel="删除中…"
          disabled={busy}
          onClick={() => onDelete(item.id)}
        />
      ) : null}
    </article>
  )
}

type FilterOption = { key: string; label: string }

function FilterSelect({
  label,
  testId,
  placeholder,
  value,
  options,
  onChange,
}: {
  label: string
  testId: string
  placeholder: string
  value: string
  options: readonly FilterOption[]
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      {label}
      <select data-testid={testId} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function FilterBar({
  options,
  bookId,
  purpose,
  category,
  onBookId,
  onPurpose,
  onCategory,
}: {
  options: LibraryOptions
  bookId: string
  purpose: string
  category: string
  onBookId: (value: string) => void
  onPurpose: (value: string) => void
  onCategory: (value: string) => void
}) {
  return (
    <div className={styles.fields}>
      <label className={styles.field}>
        按书筛选
        <input
          data-testid="filter-book-id"
          value={bookId}
          placeholder="16 位图书编号或留空"
          onChange={(event) => onBookId(event.target.value.trim())}
        />
      </label>
      <FilterSelect
        label="按用途筛选"
        testId="filter-purpose"
        placeholder="全部用途"
        value={purpose}
        options={options.purposes}
        onChange={onPurpose}
      />
      <FilterSelect
        label="按分类筛选"
        testId="filter-category"
        placeholder="全部分类"
        value={category}
        options={options.categories}
        onChange={onCategory}
      />
    </div>
  )
}

function matchesBook(item: LibraryItem, bookId: string): boolean {
  if (bookId.length === 0) return true
  return item.bookId === bookId || item.bookId === null
}

function filterItems(
  items: readonly LibraryItem[],
  filters: { bookId: string; purpose: string; category: string },
): LibraryItem[] {
  return items.filter(
    (item) =>
      matchesBook(item, filters.bookId) &&
      (filters.purpose.length === 0 || item.purpose === filters.purpose) &&
      (filters.category.length === 0 || item.category === filters.category),
  )
}

export function LibraryItems({
  frameBase,
  items,
  options,
  canWrite,
  busyItemId,
  onDelete,
}: {
  frameBase: string
  items: readonly LibraryItem[]
  options: LibraryOptions
  canWrite: boolean
  busyItemId: string
  onDelete: (itemId: string) => void
}) {
  const [bookId, setBookId] = useState('')
  const [purpose, setPurpose] = useState('')
  const [category, setCategory] = useState('')
  const assets = useVideoVersions(frameBase, items)
  const visible = filterItems(items, { bookId, purpose, category })
  return (
    <section className={styles.panel} data-testid="library-items-panel">
      <ItemsHeading count={visible.length} total={items.length} />
      <FilterBar
        options={options}
        bookId={bookId}
        purpose={purpose}
        category={category}
        onBookId={setBookId}
        onPurpose={setPurpose}
        onCategory={setCategory}
      />
      {visible.length === 0 ? (
        <p className={styles.panelNote} data-testid="library-items-empty">
          {items.length === 0 ? '项目中还没有素材，先在上方选择本机文件并上传。' : '没有符合筛选条件的素材。'}
        </p>
      ) : (
        <div className={styles.itemGrid}>
          {visible.map((item) => (
            <ItemCard
              assets={assets}
              key={item.id}
              item={item}
              canWrite={canWrite}
              busy={busyItemId === item.id}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function ItemsHeading({ count, total }: { count: number; total: number }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>2. 项目素材集</h2>
        <p className={styles.panelNote}>
          图书自动选镜仅使用 MP4。可解码的 WebM 可用于取帧和工程剪辑。首帧仅供辨认，不能保证整段可用。
        </p>
      </div>
      <span className="count-badge" data-testid="library-item-count">
        {count} / {total} 条
      </span>
    </div>
  )
}
