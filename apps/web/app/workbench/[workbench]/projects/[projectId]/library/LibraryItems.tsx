'use client'

import { ActionButton } from '@optisensus/ui'
import { useState } from 'react'
import { isSelectableItem } from './selection-model.ts'
import { itemDetail } from '../../../../../../lib/library-format.ts'
import type { LibraryItem, LibraryOptions } from '../../../../../../lib/library-types.ts'
import { LibraryFrame, useVideoVersions } from './LibraryFrame.tsx'
import styles from './library.module.css'

function ItemCard({
  assets,
  item,
  canWrite,
  busy,
  onFill,
  onDelete,
}: {
  assets: ReturnType<typeof useVideoVersions>
  item: LibraryItem
  canWrite: boolean
  busy: boolean
  onFill: (item: LibraryItem) => void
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
      <LibraryFrame item={item} assets={assets} />
      <ItemInfo item={item} />
      {canWrite ? (
        <div className={styles.actions}>
          {isSelectableItem(item, item.bookId ?? '', item.purpose) && (
            <ActionButton
              label="填入选镜条件"
              variant="secondary"
              disabled={busy}
              onClick={() => onFill(item)}
            />
          )}
          <ActionButton
            label="删除"
            variant="ghost"
            testId="delete-item"
            busy={busy}
            busyLabel="删除中…"
            disabled={busy}
            onClick={() => onDelete(item.id)}
          />
        </div>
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

type FilterProps = {
  query: string
  onQuery: (s: string) => void
  options: LibraryOptions
  bookId: string
  purpose: string
  category: string
  onBookId: (value: string) => void
  onPurpose: (value: string) => void
  onCategory: (value: string) => void
}
function FilterBar(props: FilterProps) {
  return (
    <>
      <div className={[styles.fields, styles.filters].join(' ')}>
        <label className={styles.field}>
          搜索素材或文件名
          <input
            type="search"
            maxLength={96}
            value={props.query}
            placeholder="名称或路径"
            onChange={(e) => props.onQuery(e.target.value)}
          />
        </label>
        <label className={styles.field}>
          按书筛选
          <input
            data-testid="filter-book-id"
            value={props.bookId}
            placeholder="图书编号"
            onChange={(event) => props.onBookId(event.target.value.trim())}
          />
        </label>
        <FilterSelect
          label="按用途筛选"
          testId="filter-purpose"
          placeholder="全部用途"
          value={props.purpose}
          options={props.options.purposes}
          onChange={props.onPurpose}
        />
        <FilterSelect
          label="按分类筛选"
          testId="filter-category"
          placeholder="全部分类"
          value={props.category}
          options={props.options.categories}
          onChange={props.onCategory}
        />
      </div>
      {(props.query || props.bookId || props.purpose || props.category) && (
        <div className={styles.actions}>
          <ActionButton
            label="清空筛选"
            variant="ghost"
            onClick={() => {
              props.onQuery('')
              props.onBookId('')
              props.onPurpose('')
              props.onCategory('')
              document.getElementById('library-items')?.focus()
            }}
          />
        </div>
      )}
    </>
  )
}

function matchesBook(item: LibraryItem, bookId: string): boolean {
  if (bookId.length === 0) return true
  return item.bookId === bookId || item.bookId === null
}

function filterItems(
  items: readonly LibraryItem[],
  filters: { query: string; bookId: string; purpose: string; category: string },
): LibraryItem[] {
  const term = filters.query.toLowerCase().trim()
  return items.filter(
    (item) =>
      item.relativePath.toLowerCase().includes(term) &&
      matchesBook(item, filters.bookId) &&
      (filters.purpose.length === 0 || item.purpose === filters.purpose) &&
      (filters.category.length === 0 || item.category === filters.category),
  )
}

type ItemsProps = {
  refresh: () => Promise<void>
  loading: boolean
  frameBase: string
  items: readonly LibraryItem[]
  options: LibraryOptions
  canWrite: boolean
  busyItemIds: ReadonlySet<string>
  onFill: (item: LibraryItem) => void
  onDelete: (itemId: string) => void
}
export function LibraryItems({
  refresh,
  loading,
  frameBase,
  items,
  options,
  canWrite,
  busyItemIds,
  onFill,
  onDelete,
}: ItemsProps) {
  const [query, setQuery] = useState('')
  const [bookId, setBookId] = useState('')
  const [purpose, setPurpose] = useState('')
  const [category, setCategory] = useState('')
  const assets = useVideoVersions(frameBase, items)
  const visible = filterItems(items, { query, bookId, purpose, category })
  return (
    <section className={styles.panel} id="library-items" tabIndex={-1} data-testid="library-items-panel">
      <ItemsHeading refresh={refresh} loading={loading} count={visible.length} total={items.length} />
      <FilterBar
        query={query}
        onQuery={setQuery}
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
          {items.length
            ? '没有符合筛选条件的素材。'
            : canWrite
              ? '项目中还没有素材，先在上方选择本机文件并上传。'
              : '项目暂无素材。成员添加后，可刷新查看。'}
        </p>
      ) : (
        <div className={styles.itemGrid}>
          {visible.map((item) => (
            <ItemCard
              assets={assets}
              key={item.id}
              item={item}
              canWrite={canWrite}
              busy={busyItemIds.has(item.id)}
              onFill={onFill}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function ItemsHeading({
  count,
  total,
  refresh,
  loading,
}: Pick<ItemsProps, 'refresh' | 'loading'> & { count: number; total: number }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>项目素材</h2>
        <ActionButton
          label="刷新素材"
          variant="ghost"
          busy={loading}
          disabled={loading}
          onClick={() => void refresh()}
        />
        <details className={styles.panelNote}>
          <summary>选镜范围</summary>图书自动选镜仅使用 MP4。填入条件只带入图书和用途，不会预留镜头。WebM
          可解码时可用于取帧和剪辑。
        </details>
      </div>
      <span className="count-badge" data-testid="library-item-count">
        {count} / {total} 条
      </span>
    </div>
  )
}

function ItemInfo({ item }: { item: LibraryItem }) {
  return (
    <div className={styles.itemMain}>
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
      <details className={styles.muted}>
        <summary>文件详情</summary>
        更新于 {item.updatedAt.replace('T', ' ').slice(0, 19)} · SHA-256 {item.sha256}
      </details>
    </div>
  )
}
