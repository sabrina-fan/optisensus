import { useMemo, useRef, useState } from 'react'
import { asRecord, type JsonRecord } from '../../../lib/identity-client.ts'
import styles from './BundleDirectory.module.css'

type Props = { title: '社区模板' | '视频示例'; content: unknown; version: number }
type Field = [string, string]
type Entry = { name: string; meta: string[]; fields: Field[]; keywords: string }
const pageSize = 12

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function labels(value: unknown) {
  return Array.isArray(value) ? value.map(text).filter(Boolean).join(' · ') : ''
}

function templateFields(item: JsonRecord): Field[] {
  return [
    ['摘要', text(item.summary)],
    ['用途', text(item.useWhen)],
    ['输出', text(item.output)],
    ['分类', labels(item.categories)],
  ]
}

function videoFields(item: JsonRecord): Field[] {
  return [
    ['分类', text(item.class)],
    ['说明', text(item.about)],
    ['标签', labels(item.tags)],
  ]
}

function videoDuration(seconds: unknown) {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? [seconds + ' 秒'] : []
}

function normalize(value: string) {
  return value.normalize('NFKC').trim().toLowerCase()
}

// Only index the same plain-text fields that the employee can read.
function entries({ title, content, version }: Props): Entry[] {
  if (!Array.isArray(content)) return []
  const templates = title === '社区模板'
  const describe = templates ? templateFields : videoFields
  const result: Entry[] = []
  for (const value of content) {
    const item = asRecord(value)
    if (!item) continue
    const name = text(item.name)
    if (!name) continue
    const meta = templates
      ? [text(item.platform), text(item.id)].filter(Boolean)
      : videoDuration(item.seconds)
    const fields = version >= 2 ? describe(item).filter(([, v]) => v) : []
    const keywords = normalize([name, ...meta, ...fields.map(([, v]) => v)].join(' '))
    result.push({ name, meta, fields, keywords })
  }
  return result
}

function DirectoryItem({ entry }: { entry: Entry }) {
  return (
    <li className={styles.item}>
      <div className={styles.heading}>
        <strong>{entry.name}</strong>
        {entry.meta.map((value, i) => (
          <span key={i}>{value}</span>
        ))}
      </div>
      {entry.fields.length > 0 && (
        <dl className={styles.fields}>
          {entry.fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  )
}

export function BundleDirectory({ title, content, version }: Props) {
  const top = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const all = useMemo(() => entries({ title, content, version }), [title, content, version])
  const term = normalize(query)
  const matches = term ? all.filter((entry) => entry.keywords.includes(term)) : all
  const pages = Math.ceil(matches.length / pageSize)
  const start = page * pageSize
  const visible = matches.slice(start, start + pageSize)
  function showPage(next: number) {
    setPage(next)
    // The sticky controls stay focused even when the previous page was scrolled to its end.
    top.current?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <section className={styles.directory} aria-label={title}>
      <div ref={top} />
      <div className={styles.toolbar}>
        <input
          type="search"
          aria-label={'搜索' + title}
          placeholder={'搜索' + title}
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value)
            showPage(0)
          }}
        />
        <span role="status">
          {matches.length} 项{pages > 1 && ' · ' + (page + 1) + ' / ' + pages + ' 页'}
        </span>
        {pages > 1 && (
          <div className={styles.pager}>
            <button type="button" disabled={page === 0} onClick={() => showPage(page - 1)}>
              上一页
            </button>
            <button type="button" disabled={page + 1 === pages} onClick={() => showPage(page + 1)}>
              下一页
            </button>
          </div>
        )}
      </div>
      {visible.length ? (
        <ul className={styles.list}>
          {visible.map((entry, i) => (
            <DirectoryItem key={start + i} entry={entry} />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>{term ? '没有匹配的条目' : '暂无可展示的条目'}</p>
      )}
    </section>
  )
}
