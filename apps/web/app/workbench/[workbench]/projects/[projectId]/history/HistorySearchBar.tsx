'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { historyRetentionHint } from '../../../../../../lib/project-history-model.ts'
import type { ProjectHistoryList } from '../../../../../../lib/project-history-types.ts'
import styles from './history.module.css'

function versionOptionsOf(list: ProjectHistoryList | null, applied: number | null): number[] {
  const versions = new Set<number>()
  for (const entry of list?.entries ?? []) versions.add(entry.versionNo)
  if (applied !== null) versions.add(applied)
  return [...versions].sort((left, right) => right - left)
}

function FilterTabs({
  deleted,
  disabled,
  onDeleted,
}: {
  deleted: boolean
  disabled: boolean
  onDeleted: (deleted: boolean) => void
}) {
  return (
    <div className={styles.tabs} role="tablist" aria-label="历史成片筛选">
      <button
        type="button"
        role="tab"
        aria-selected={!deleted}
        className={!deleted ? styles.tabActive : styles.tab}
        data-testid="history-filter-active"
        disabled={disabled}
        onClick={() => onDeleted(false)}
      >
        有效历史
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={deleted}
        className={deleted ? styles.tabActive : styles.tab}
        data-testid="history-filter-deleted"
        disabled={disabled}
        onClick={() => onDeleted(true)}
      >
        已删除回收区
      </button>
    </div>
  )
}

function SearchFields({
  versions,
  query,
  version,
  busy,
  onQuery,
  onVersion,
}: {
  versions: number[]
  query: string
  version: number | null
  busy: boolean
  onQuery: (value: string) => void
  onVersion: (value: number | null) => void
}) {
  return (
    <div className={styles.fieldGrid}>
      <label className={styles.field}>
        <span>按标题、风格、分类或文件名查找</span>
        <input
          type="search"
          data-testid="history-search-input"
          value={query}
          placeholder="例如 审批 或 标题关键词"
          disabled={busy}
          onChange={(event) => onQuery(event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>按版本查找</span>
        <select
          data-testid="history-version-select"
          value={version === null ? '' : String(version)}
          disabled={busy}
          onChange={(event) => onVersion(event.target.value === '' ? null : Number(event.target.value))}
        >
          <option value="">全部版本</option>
          {versions.map((entry) => (
            <option key={entry} value={String(entry)}>
              V{entry}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function useSearchForm(
  list: ProjectHistoryList | null,
  applied: { query: string; version: number | null },
  onSearch: (input: { query: string; version: number | null }) => void,
) {
  const [query, setQuery] = useState(applied.query)
  const [version, setVersion] = useState<number | null>(applied.version)
  const [versions, setVersions] = useState<number[]>(() => versionOptionsOf(list, applied.version))
  useEffect(() => {
    const latest = versionOptionsOf(list, applied.version)
    setVersions((current) => [...new Set([...current, ...latest])].sort((left, right) => right - left))
  }, [list, applied.version])
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSearch({ query, version })
  }
  const reset = () => {
    setQuery('')
    setVersion(null)
    onSearch({ query: '', version: null })
  }
  return { query, setQuery, version, setVersion, versions, submit, reset }
}

function SearchActions({ busy, reset }: { busy: boolean; reset: () => void }) {
  return (
    <div className={styles.actions}>
      <button
        type="submit"
        className="os-button os-button--primary"
        data-testid="history-search-submit"
        disabled={busy}
      >
        查找历史版本
      </button>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="history-search-reset"
        disabled={busy}
        onClick={reset}
      >
        重置条件
      </button>
    </div>
  )
}

export function HistorySearchBar({
  list,
  applied,
  busy,
  onSearch,
  onDeleted,
}: {
  list: ProjectHistoryList | null
  applied: { query: string; version: number | null; deleted: boolean }
  busy: boolean
  onSearch: (input: { query: string; version: number | null }) => void
  onDeleted: (deleted: boolean) => void
}) {
  const form = useSearchForm(list, applied, onSearch)
  return (
    <section className={styles.panel} data-testid="history-search-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>按版本查找与回收区</p>
          <h2>版本历史筛选</h2>
        </div>
        <FilterTabs deleted={applied.deleted} disabled={busy} onDeleted={onDeleted} />
      </div>
      <p className={styles.hint} data-testid="history-retention-hint">
        {historyRetentionHint(list?.retentionDays ?? 60)}
      </p>
      <form className={styles.searchForm} onSubmit={form.submit}>
        <SearchFields
          versions={form.versions}
          query={form.query}
          version={form.version}
          busy={busy}
          onQuery={form.setQuery}
          onVersion={form.setVersion}
        />
        <SearchActions busy={busy} reset={form.reset} />
      </form>
    </section>
  )
}
