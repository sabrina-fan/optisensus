'use client'

import type { StudioBookDetail } from '../../../../../../lib/book-studio-client.ts'
import { NativeStyleSample } from './NativeStyleSample.tsx'
import { StyleCover, StyleFilm, useCovers, bookFilms } from './StyleCover.tsx'
import { useState, useMemo, useId } from 'react'

import type { CreationCatalog, CreationModeId } from '../../../../../../lib/book-studio-creation-client.ts'
import { BillingCard, ModelSummary } from './StudioCreationBilling.tsx'
import styles from './book-studio.module.css'
import creationStyles from './creation.module.css'
import statusStyles from './status.module.css'

export function ModeTabs({
  catalog,
  mode,
  disabled,
  onChoose,
}: {
  catalog: CreationCatalog
  mode: CreationModeId
  disabled: boolean
  onChoose: (mode: CreationModeId) => void
}) {
  const hint = useId()
  return (
    <>
      <div className={creationStyles.creationModes} data-testid="creation-modes">
        {catalog.modes.map((entry) => {
          const active = entry.id === mode
          return (
            <button
              key={entry.id}
              type="button"
              className={styles.tab}
              data-testid={`creation-mode-${entry.id}`}
              data-active={String(active)}
              title={entry.description}
              aria-describedby={active ? hint : undefined}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChoose(entry.id)}
            >
              <strong>{entry.label}</strong>
            </button>
          )
        })}
      </div>
      <p id={hint} role="status" data-testid="creation-mode-hint" className={styles.hint}>
        {catalog.modes.find((item) => item.id === mode)?.description}
      </p>
    </>
  )
}

function StyleOption({
  style,
  position,
  children,
  disabled,
  onToggle,
}: {
  style: CreationCatalog['styles'][number]
  position: number
  children: React.ReactNode
  disabled: boolean
  onToggle: (styleId: string) => void
}) {
  return (
    <label
      className={creationStyles.styleOption}
      data-testid={`creation-style-${style.id}`}
      data-selected={String(position > 0)}
    >
      <input type="checkbox" checked={position > 0} disabled={disabled} onChange={() => onToggle(style.id)} />
      {children}
      <span>
        {position > 0 && <small>第 {position} 款</small>}
        <strong title={style.id}>
          {style.id.startsWith('CY-') ? style.name : style.id + ' ' + style.name}
        </strong>
        <small>
          {style.layoutName} · {style.library ?? '图书内置'}
          {style.tags.length > 0
            ? ` · ${style.tags.filter((tag) => tag !== style.layoutName).join(' / ')}`
            : ''}
        </small>
      </span>
    </label>
  )
}

function useStyleFilters(catalog: CreationCatalog) {
  const [query, setQuery] = useState('')
  const [layout, setLayout] = useState('')
  const [library, setLibrary] = useState('')
  const layouts = [...new Set(catalog.styles.map((s) => s.layoutName))]
  const libraries = [...new Set(catalog.styles.map((s) => s.library ?? '图书内置'))]
  const keyword = query.trim().toLowerCase()
  const visible = catalog.styles.filter(
    (s) =>
      (!layout || s.layoutName === layout) &&
      (!library || (s.library ?? '图书内置') === library) &&
      [s.id, s.name, s.layoutName, ...s.tags].some((value) => value.toLowerCase().includes(keyword)),
  )
  return {
    query,
    setQuery,
    layout,
    setLayout,
    library,
    setLibrary,
    layouts,
    libraries,
    visible,
    active: Boolean(keyword || layout || library),
  }
}

function StyleFilters({ filters, total }: { filters: ReturnType<typeof useStyleFilters>; total: number }) {
  const { query, setQuery, layout, setLayout, library, setLibrary, layouts, libraries, visible } = filters
  return (
    <div className={creationStyles.filters}>
      <input
        type="search"
        className="os-input"
        aria-label="搜索风格"
        placeholder="搜索名称、编号或关键词"
        data-testid="creation-style-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {libraries.length > 1 ? (
        <select
          aria-label="风格库"
          className="os-input"
          value={library}
          onChange={(e) => setLibrary(e.target.value)}
        >
          <option value="">全部风格库</option>
          {libraries.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      ) : null}
      <select
        aria-label="版式"
        className="os-input"
        data-testid="creation-layout-filter"
        value={layout}
        onChange={(e) => setLayout(e.target.value)}
      >
        <option value="">全部 {layouts.length} 种版式</option>
        {layouts.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <span aria-live="polite">
        {visible.length ? `显示 ${visible.length} / ${total} 款` : '没有匹配的风格'}
      </span>
    </div>
  )
}

type StylePickerProps = {
  catalog: CreationCatalog
  workspaceId: string
  book: StudioBookDetail
  selected: string[]
  disabled: boolean
  onToggle: (styleId: string) => void
  onToggleAll: () => void
}

function StyleList({
  book,
  workspaceId,
  catalog,
  selected,
  disabled,
  onToggle,
  visible,
}: Omit<StylePickerProps, 'onToggleAll'> & { visible: CreationCatalog['styles'] }) {
  const covers = useCovers(workspaceId, catalog)
  const films = useMemo(() => bookFilms(book), [book])
  return (
    <div className={creationStyles.styleGrid}>
      {visible.map((style) => {
        const position = selected.indexOf(style.id) + 1
        const row = covers?.get(style.id)
        const film = films.get(style.id)
        return (
          <div key={style.id} className={creationStyles.choice}>
            <StyleOption
              style={style}
              position={position}
              disabled={disabled || (selected.length >= catalog.maxStyles && !position)}
              onToggle={onToggle}
            >
              {row?.mediaCount && row.title === style.name ? (
                <StyleCover workspaceId={workspaceId} style={style} row={row} />
              ) : (
                <NativeStyleSample style={style} />
              )}
            </StyleOption>
            {film && <StyleFilm key={film.id} film={film} style={style} />}
          </div>
        )
      })}
    </div>
  )
}

function SelectionOrder({ selected, catalog, disabled, onToggle }: StylePickerProps) {
  return (
    <ol className={creationStyles.selectionOrder} aria-label="风格选择顺序">
      {selected.map((id, index) => (
        <li key={id}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onToggle(id)}
            aria-label={'取消第 ' + (index + 1) + ' 款 ' + id}
          >
            {index + 1}. {catalog.styles.find((s) => s.id === id)?.name ?? id} ×
          </button>
        </li>
      ))}
    </ol>
  )
}

export function StylePicker(props: StylePickerProps) {
  const { catalog, selected, disabled, onToggleAll } = props
  const filters = useStyleFilters(catalog)
  const limit = Math.min(catalog.styles.length, catalog.maxStyles)
  const allSelected = limit > 0 && selected.length === limit
  return (
    <div className={styles.block} data-testid="creation-style-picker">
      <div className={styles.blockHead}>
        <strong>指定风格（1～{catalog.maxStyles} 款）</strong>
        <span data-testid="creation-style-count">
          已选 {selected.length}/{catalog.maxStyles}
        </span>
        <button
          type="button"
          className={styles.smallButton}
          data-testid="creation-select-all-styles"
          hidden={filters.active}
          disabled={disabled}
          onClick={onToggleAll}
        >
          {allSelected ? '清空已选' : `选择目录前 ${limit} 款`}
        </button>
      </div>
      <StyleFilters filters={filters} total={catalog.styles.length} />
      {selected.length > 0 ? <SelectionOrder {...props} /> : null}
      <StyleList {...props} visible={filters.visible} />
    </div>
  )
}

function UnavailableSources({ catalog }: { catalog: CreationCatalog }) {
  if (catalog.unavailableSources.length === 0) return null
  return (
    <div className={statusStyles.unavailable} data-testid="creation-unavailable-sources">
      <strong>暂不可延续的历史成片</strong>
      <ul>
        {catalog.unavailableSources.map((entry) => (
          <li key={entry.exportId} data-testid="creation-unavailable-source" data-export-id={entry.exportId}>
            {entry.title || entry.exportId}（{entry.exportId}）：{entry.reason}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function FollowPicker({
  catalog,
  sourceExportId,
  disabled,
  onChoose,
}: {
  catalog: CreationCatalog
  sourceExportId: string
  disabled: boolean
  onChoose: (exportId: string) => void
}) {
  return (
    <div className={styles.block} data-testid="creation-follow-picker">
      <label className={styles.field}>
        <span>历史成片（仅限本书）</span>
        <select
          data-testid="creation-follow-source"
          value={sourceExportId}
          disabled={disabled}
          onChange={(event) => onChoose(event.target.value)}
        >
          <option value="">请选择本书历史成片</option>
          {catalog.sources.map((source) => (
            <option key={source.exportId} value={source.exportId}>
              {source.exportId} · {source.styleId} {source.styleName} · {source.layoutName} · 节奏{' '}
              {source.rhythm.length} 段
            </option>
          ))}
        </select>
      </label>
      <p className={styles.hint}>
        爆款延续只选择同一本书的历史成片，沿用其版式与切镜节奏，但会使用当前草稿的新配音与新素材重新渲染。
      </p>
      <UnavailableSources catalog={catalog} />
      {catalog.sources.length === 0 ? (
        <p className={styles.note} data-testid="creation-no-sources">
          本书暂无可延续的历史成片，请先完成一次普通出片或指定风格创作。
        </p>
      ) : null}
    </div>
  )
}

export function FreeControls({
  catalog,
  profileKey,
  brief,
  disabled,
  onProfile,
  onBrief,
}: {
  catalog: CreationCatalog
  profileKey: string
  brief: string
  disabled: boolean
  onProfile: (profileKey: string) => void
  onBrief: (brief: string) => void
}) {
  const briefLength = Array.from(brief).length
  return (
    <div className={styles.stack} data-testid="creation-free-fields">
      <label className={styles.field}>
        <span>自由创作要求（选填，最多 500 字）</span>
        <textarea
          data-testid="creation-free-brief"
          rows={3}
          value={brief}
          disabled={disabled}
          placeholder="描述想要的画面结构、字幕与节奏，只生成白名单 AST 纯片段。"
          onChange={(event) => onBrief(event.target.value)}
        />
      </label>
      <span className={styles.hint} data-testid="creation-free-brief-count">
        已填写 {briefLength}/500 字
      </span>
      <label className={styles.field}>
        <span>自由创作模型（提交前展示模型与计费条件）</span>
        <select
          data-testid="creation-free-model"
          value={profileKey}
          disabled={disabled}
          onChange={(event) => onProfile(event.target.value)}
        >
          {catalog.freeModels.length === 0 ? <option value="">暂无可用模型</option> : null}
          {catalog.freeModels.map((model) => (
            <option key={model.profileKey} value={model.profileKey} disabled={!model.available}>
              {model.displayName}（{model.modelId}）{model.available ? '' : ' · 不可用'}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function FreeSummary({ catalog, profileKey }: { catalog: CreationCatalog; profileKey: string }) {
  const model = catalog.freeModels.find((entry) => entry.profileKey === profileKey)
  const modelsError = catalog.freeModelsError
  return (
    <div className={styles.stack} data-testid="creation-free-summary">
      {modelsError ? (
        <p className={statusStyles.warning} data-testid="creation-free-models-error">
          自由创作模型不可用：{modelsError.message}（{modelsError.code}）
        </p>
      ) : null}
      {model ? (
        <>
          <ModelSummary model={model} testId="creation-free-model-info" />
          <BillingCard billing={model.billing} testId="creation-free-billing" />
        </>
      ) : (
        <p className={styles.note} data-testid="creation-free-no-model">
          尚未配置可用的自由创作模型，无法提交自由创作。
        </p>
      )}
      <p className={styles.note} data-testid="creation-free-confirm-note">
        自由创作提交后先进入待确认状态，不会立即调用模型或渲染；只有核对模型与计费条件并勾选确认后才在一次性沙箱中执行。
      </p>
    </div>
  )
}
