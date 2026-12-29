'use client'

import { TechnicalDetails } from '@optisensus/ui'
import { AssetBrowser, CopyValue } from '../asset-browser/index.ts'
import css from './styles.module.css'
import { useMemo, useState } from 'react'
import {
  AUTHORIZATION_LABELS,
  entryCardState,
  formatExpiry,
  galleryKindLabel,
  LIBRARY_LABELS,
  type GalleryEntryView,
  type GalleryLibrary,
} from '../../../lib/gallery-model.ts'

const slots = { preview: ({ entry }: { entry: GalleryEntryView }) => <EntryCard entry={entry} /> }

function EntryCard({ entry }: { entry: GalleryEntryView }) {
  return (
    <div
      className={css.source}
      data-testid="gallery-entry"
      data-entry-id={entry.entryId}
      data-reference-allowed={String(entry.referenceAllowed)}
      data-style-bindable={String(entry.styleBindable)}
      data-authorization-active={String(entry.authorizationActive)}
      data-cover-source={entry.coverSource}
      data-preview-source={entry.previewSource ?? ''}
    >
      <p className="gallery-meta">
        {LIBRARY_LABELS[entry.library]} · {galleryKindLabel(entry.kind)} · {entry.family}
      </p>
      <div className="gallery-media-row">
        <span className="gallery-media-chip" data-testid="gallery-cover-label">
          封面 · {entry.cover.label}
        </span>
        <span className="gallery-media-chip" data-testid="gallery-preview-label">
          样片 · {entry.preview?.label ?? '无可用样片'}
        </span>
      </div>
      <p
        className="gallery-entry-state"
        data-testid="gallery-entry-state"
        data-reference-allowed={String(entry.referenceAllowed)}
      >
        {entryCardState(entry)}
      </p>
      <p className="gallery-auth-line" data-testid="gallery-entry-auth">
        {AUTHORIZATION_LABELS[entry.authorization.status]} · {entry.authorization.scope} ·{' '}
        {entry.authorization.licenseId ?? '无授权编号'} · {formatExpiry(entry.authorization.expiresAt)}
      </p>
      {entry.note && <p className="gallery-note">{entry.note}</p>}
      <TechnicalDetails summary="条目编号">
        <CopyValue label="条目编号" value={entry.entryId} />
      </TechnicalDetails>
    </div>
  )
}

function filterEntries(
  entries: readonly GalleryEntryView[],
  mode: 'all' | 'reference' | 'style',
  library: GalleryLibrary | '',
): GalleryEntryView[] {
  return entries.filter((entry) => {
    if (library !== '' && entry.library !== library) return false
    if (mode === 'reference') return entry.referenceAllowed
    if (mode === 'style') return entry.styleBindable
    return true
  })
}

function EntriesFilters({
  mode,
  setMode,
  library,
  setLibrary,
  libraries,
}: {
  mode: 'all' | 'reference' | 'style'
  setMode: (mode: 'all' | 'reference' | 'style') => void
  library: GalleryLibrary | ''
  setLibrary: (library: GalleryLibrary | '') => void
  libraries: readonly GalleryLibrary[]
}) {
  return (
    <div className="gallery-filter-bar">
      <label className="gallery-field">
        <span>筛选模式</span>
        <select
          className="os-input"
          data-testid="gallery-mode-select"
          value={mode}
          onChange={(event) => setMode(event.target.value as 'all' | 'reference' | 'style')}
        >
          <option value="all">全部条目</option>
          <option value="reference">可作参考片</option>
          <option value="style">可绑定风格</option>
        </select>
      </label>
      <label className="gallery-field">
        <span>来源库</span>
        <select
          className="os-input"
          data-testid="gallery-library-select"
          value={library}
          onChange={(event) => setLibrary(event.target.value as GalleryLibrary | '')}
        >
          <option value="">全部来源库</option>
          {libraries.map((value) => (
            <option key={value} value={value}>
              {LIBRARY_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function GalleryEntries({
  entries,
  loading,
}: {
  entries: readonly GalleryEntryView[]
  loading: boolean
}) {
  const [mode, setMode] = useState<'all' | 'reference' | 'style'>('all')
  const [library, setLibrary] = useState<GalleryLibrary | ''>('')
  const libraries = useMemo(() => Array.from(new Set(entries.map((entry) => entry.library))), [entries])
  const [query, setQuery] = useState('')
  const search = { value: query, change: setQuery, placeholder: '搜索名称、编号或系列' }
  const keyword = query.trim().toLowerCase()
  const visible = filterEntries(entries, mode, library)
    .filter((entry) =>
      [entry.name, entry.entryId, entry.family].some((value) => value.toLowerCase().includes(keyword)),
    )
    .map((entry) => ({ id: entry.entryId, title: entry.name, entry }))
  return (
    <section className="gallery-section" data-testid="gallery-entries-section">
      <div className="gallery-section-head">
        <div>
          <h3>图鉴条目与样片来源</h3>
          <p className="gallery-hint">
            示意封面、旧版近似与本地演示样片不可作为参考片；授权有效才可绑定风格。
          </p>
        </div>
        <span className="count-badge" data-testid="gallery-entry-count">
          {visible.length} 条
        </span>
      </div>
      <EntriesFilters
        mode={mode}
        setMode={setMode}
        library={library}
        setLibrary={setLibrary}
        libraries={libraries}
      />
      <AssetBrowser
        testPrefix="gallery"
        access="read"
        entries={visible}
        query={search}
        loading={loading}
        empty={<span data-testid="gallery-entries-empty">当前筛选条件下没有图鉴条目。</span>}
        slots={slots}
      />
    </section>
  )
}
