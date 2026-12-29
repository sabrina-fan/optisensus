'use client'

import { usePendingActions } from '@optisensus/ui'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { AssetEntry as Entry, AssetView, AssetBrowserProps } from './types.ts'
import { AssetItem } from './AssetItem.tsx'
import styles from './Browser.module.css'

function ViewButton({ view, switchView }: { view: AssetView; switchView: () => void }) {
  const label = view === 'list' ? '网格视图' : '列表视图'
  return (
    <button
      type="button"
      className="os-button os-button--ghost"
      aria-label={label}
      title={label}
      onClick={switchView}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        {view === 'list' ? (
          <path d="M2 2h6v6H2zM12 2h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z" />
        ) : (
          <path d="M2 4h3m3 0h10M2 10h3m3 0h10M2 16h3m3 0h10" />
        )}
      </svg>
    </button>
  )
}

function RetryLoad<T extends Entry>({
  options,
  onRetry,
}: {
  options: AssetBrowserProps<T>
  onRetry: () => void
}) {
  const retry = usePendingActions()
  const error = options.error
  if (!error || options.loading) return null
  return (
    <div className={styles.failure} role="alert">
      {error.message}
      <button
        type="button"
        className="os-button"
        disabled={options.disabled || retry.pending.has('retry')}
        onClick={() => {
          onRetry()
          void retry.run('retry', error.retry)
        }}
      >
        重试加载
      </button>
    </div>
  )
}

function BrowserTools<T extends Entry>({
  options,
  search,
  view,
  switchView,
}: {
  options: AssetBrowserProps<T>
  search: RefObject<HTMLInputElement | null>
  view: AssetView
  switchView: () => void
}) {
  const { query, filters, create, access, testPrefix: prefix = 'browser' } = options
  const [expanded, setExpanded] = useState(false)
  return (
    <div className={styles.tools} data-testid={`${prefix}-assets-filters`}>
      {access === 'write' && create}
      {filters && (
        <button
          type="button"
          className="os-button os-button--ghost"
          data-testid={`${prefix}-filter-toggle`}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起筛选' : '筛选'}
          {filters.active > 0 && ` · ${filters.active}`}
        </button>
      )}
      <input
        ref={search}
        type="search"
        aria-label="关键词"
        className="os-input"
        data-testid={`${prefix}-search-input`}
        value={query.value}
        placeholder={query.placeholder ?? '搜索素材'}
        onChange={(e) => query.change(e.target.value)}
      />
      <ViewButton view={view} switchView={switchView} />
      <RetryLoad options={options} onRetry={() => search.current?.focus()} />
      {expanded && filters && <div className={styles.filters}>{filters.controls}</div>}
    </div>
  )
}

export function AssetBrowser<T extends Entry>(options: AssetBrowserProps<T>) {
  const { entries, access, loading, empty, testPrefix: prefix = 'browser' } = options
  const [view, setView] = useState<AssetView>(options.initialView ?? 'list')
  const search = useRef<HTMLInputElement>(null)
  const focusedItem = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const item = focusedItem.current
    if (!item || item.isConnected) return
    focusedItem.current = null
    if (document.activeElement === document.body) search.current?.focus()
  }, [entries, access])
  if (access === 'revoked') return <p role="alert">访问权限已变化，请刷新页面。</p>
  return (
    <div
      className={styles.browser}
      onFocusCapture={(event) => {
        focusedItem.current = event.target.closest('[data-entry-id][data-selected]')
      }}
    >
      <BrowserTools
        options={options}
        search={search}
        view={view}
        switchView={() => setView(view === 'list' ? 'grid' : 'list')}
      />
      <div
        className={styles.items}
        data-view={view}
        data-testid={`${prefix}-assets-list`}
        data-loading={loading}
        aria-busy={loading}
      >
        {!entries.length && (!options.error || loading) && (
          <div
            role="status"
            className={styles.status}
            data-testid={`${prefix}-assets-${loading ? 'loading' : 'empty'}`}
          >
            {loading ? '加载素材中…' : empty}
          </div>
        )}
        {entries.map((entry) => (
          <AssetItem key={`${access}:${entry.id}`} entry={entry} options={options} />
        ))}
      </div>
    </div>
  )
}
