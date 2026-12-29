'use client'
import { useEffect, useMemo, useState, useRef, type ReactNode } from 'react'
import { bundleClient, type BundleSummary, type BundleResource } from '../../../lib/bundles.ts'
import css from './styles.module.css'

const size = 24
export function normalized(value: string) {
  return value.normalize('NFKC').trim().toLowerCase()
}
function groupOf(row: BundleSummary) {
  return row.key.split('-')[0] ?? ''
}
function filterRows(rows: BundleSummary[], query: string, group: string, mode: string) {
  const words = normalized(query).split(/\s+/u)
  return rows.filter((row) => {
    if (group && groupOf(row) !== group) return false
    if (mode && String(row.mediaCount) !== mode) return false
    const index = normalized(row.title + ' ' + row.key)
    return words.every((word) => index.includes(word))
  })
}

type Props = {
  rows: BundleSummary[]
  workspaceId: string
  selected: BundleResource | undefined
  busy: boolean
  change: (row?: BundleSummary) => void
  refresh: () => void
  children: ReactNode
}
function Tile({ row, workspaceId, choose }: { row: BundleSummary; workspaceId: string; choose: () => void }) {
  const [failed, fail] = useState(false)
  return (
    <button type="button" onClick={choose} data-id={row.id}>
      <span className={css.poster}>
        {row.mediaCount && !failed ? (
          <img
            loading="lazy"
            alt=""
            src={bundleClient(workspaceId, 'cy').mediaURL(row.id, 'poster')}
            onError={() => fail(true)}
          />
        ) : (
          <span>{failed ? '封面不可用' : row.title}</span>
        )}
        {row.mediaCount > 1 && <small>▶ 样片</small>}
      </span>
      <strong>{row.title}</strong>
      <small>{row.key}</small>
    </button>
  )
}
function useIndex({ rows, change }: Props) {
  const [query, search] = useState('')
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.has('gallery')) search(params.get('style') ?? '')
  }, [])
  const [group, chooseGroup] = useState('')
  const [mode, chooseMode] = useState('')
  const [page, jump] = useState(1)
  const [extra, expand] = useState(0)
  function turn(n: number) {
    jump(n)
    expand(0)
  }
  const groups = useMemo(() => Array.from(new Set(rows.map(groupOf))).sort(), [rows])
  const visible = useMemo(() => filterRows(rows, query, group, mode), [rows, query, group, mode])
  const pages = Math.ceil(visible.length / size)
  const current = Math.min(page, pages || 1)
  function reset() {
    turn(1)
    change()
  }
  return {
    end: (current + extra) * size,
    more: () => expand(extra + 1),
    query,
    group,
    groups,
    mode,
    pages,
    current,
    visible,
    turn,
    filter: (v: string) => {
      search(v)
      reset()
    },
    category: (v: string) => {
      chooseGroup(v)
      reset()
    },
    media: (v: string) => {
      chooseMode(v)
      reset()
    },
  }
}
function Filters({ index, refresh }: { index: ReturnType<typeof useIndex>; refresh: () => void }) {
  const { visible, pages, current, turn } = index
  return (
    <div className={css.filters}>
      <input
        type="search"
        placeholder="搜风格名称或编号"
        aria-label="搜索随包风格"
        value={index.query}
        onChange={(e) => index.filter(e.target.value)}
      />
      <select aria-label="编号分组" value={index.group} onChange={(e) => index.category(e.target.value)}>
        <option value="">全部系列</option>
        {index.groups.map((g) => (
          <option key={g}>{g}</option>
        ))}
      </select>
      <select aria-label="媒体形式" value={index.mode} onChange={(e) => index.media(e.target.value)}>
        <option value="">全部形式</option>
        <option value="2">含样片</option>
        <option value="1">仅封面</option>
        <option value="0">无媒体</option>
      </select>
      <span>{visible.length} 项</span>
      {pages > 1 && (
        <div className={css.pagination}>
          <button
            type="button"
            disabled={current === 1}
            onClick={() => turn(current - 1)}
            aria-label="上一页"
          >
            ←
          </button>
          <select aria-label="图鉴页码" value={current} onChange={(e) => turn(Number(e.target.value))}>
            {Array.from({ length: pages }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} / {pages}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={current === pages}
            onClick={() => turn(current + 1)}
            aria-label="下一页"
          >
            →
          </button>
        </div>
      )}
      <button type="button" onClick={refresh}>
        刷新目录
      </button>
    </div>
  )
}
function BackBar({ back, selected }: { back: () => void; selected: BundleResource }) {
  const [copied, copy] = useState('')
  async function copyId() {
    try {
      await navigator.clipboard.writeText(selected.key)
      copy('已复制')
    } catch {
      copy('复制失败')
    }
  }
  return (
    <div className={css.row}>
      <button type="button" data-back onClick={back}>
        ← 返回图鉴
      </button>
      <button type="button" onClick={() => void copyId()}>
        {copied || '复制编号'}
      </button>
      {copied === '复制失败' && (
        <input
          aria-label="手动复制编号"
          readOnly
          value={selected.key}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </div>
  )
}
export function StyleBrowser(props: Props) {
  const index = useIndex(props)
  const { visible, current } = index
  const { children, workspaceId, change, busy, selected } = props
  const grid = useRef<HTMLDivElement>(null)

  const browser = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) browser.current?.querySelector<HTMLButtonElement>('[data-back]')?.focus()
  }, [selected])
  function back() {
    change()
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLButtonElement>('[data-id="' + selected?.id + '"]')?.focus(),
    )
  }
  return (
    <div
      ref={browser}
      className={css.browser}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && selected && !busy && !(e.target instanceof HTMLInputElement)) {
          e.preventDefault()
          back()
        }
      }}
    >
      <fieldset className={css.catalog} disabled={busy}>
        <Filters index={index} refresh={props.refresh} />
        {selected ? (
          <BackBar back={back} selected={selected} />
        ) : (
          <div className={css.grid} key={current} ref={grid} data-testid="style-grid">
            {visible.slice((current - 1) * size, index.end).map((row) => (
              <Tile
                key={row.id}
                row={row}
                workspaceId={workspaceId}
                choose={() => {
                  change(row)
                }}
              />
            ))}
            {!busy && !visible.length && props.rows.length > 0 && <p>没有匹配的风格，请调整搜索或筛选。</p>}
          </div>
        )}
        {!selected && index.end < visible.length && (
          <button type="button" onClick={index.more}>
            显示更多
          </button>
        )}
      </fieldset>
      {children}
    </div>
  )
}
