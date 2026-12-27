'use client'
import { useState } from 'react'
import type { BundleResource, BundleSummary } from '../../../lib/bundles.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { useResources } from './use-resources.ts'
import styles from './BundleShelf.module.css'

type Controls = ReturnType<typeof useResources>
const scopeNames = { shared: '工作台共享', personal: '个人专用', copy: '我的副本' }
const pageSize = 12
function Catalog({ items, resources }: { items: BundleSummary[]; resources: Controls }) {
  const [search, filter] = useState('')
  const [page, go] = useState(0)
  const q = search.trim().toLowerCase()
  const rows = items.filter((item) =>
    [item.title, item.kind, item.key, scopeNames[item.visibility]].some((value) =>
      value.toLowerCase().includes(q),
    ),
  )
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1)
  const index = Math.min(page, last)
  return (
    <div className={styles.catalog}>
      <label className="os-field">
        搜索资料
        <input
          type="search"
          className="os-input"
          placeholder="名称、类别或编号"
          value={search}
          onChange={(e) => {
            filter(e.target.value)
            go(0)
          }}
        />
      </label>
      <div className={styles.bar}>
        <span>共 {rows.length} 项</span>
        {last > 0 ? (
          <>
            <button disabled={!index} onClick={() => go(index - 1)}>
              上一页
            </button>
            <span>
              {index + 1} / {last + 1}
            </span>
            <button disabled={index === last} onClick={() => go(index + 1)}>
              下一页
            </button>
          </>
        ) : null}
      </div>
      {rows.slice(index * pageSize, index * pageSize + pageSize).map((item) => (
        <div className={styles.row} key={item.id}>
          <button
            aria-pressed={resources.selected?.id === item.id}
            disabled={resources.busy}
            onClick={() => resources.open(item.id)}
          >
            {item.title}
          </button>
          <small>
            {scopeNames[item.visibility]} · v{item.version}
          </small>
        </div>
      ))}
    </div>
  )
}
function Preview({ item, resources }: { item: BundleResource; resources: Controls }) {
  const [index, choose] = useState(0)
  const [failed, mark] = useState(false)
  const asset = item.media[index]
  if (!asset) return null
  const url = resources.mediaURL(item.id, asset.key)
  const onError = () => mark(true)
  return (
    <div className={styles.media}>
      {item.media.length > 1 ? (
        <label className="os-field">
          媒体
          <select
            className="os-input"
            value={index}
            onChange={(e) => {
              choose(Number(e.target.value))
              mark(false)
            }}
          >
            {item.media.map((m, i) => (
              <option value={i} key={m.key}>
                {i + 1} · {m.key}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {asset.contentType.startsWith('image/') ? <img src={url} alt={item.title} onError={onError} /> : null}
      {asset.contentType.startsWith('audio/') ? (
        <audio src={url} controls preload="none" onError={onError} />
      ) : null}
      {asset.contentType.startsWith('video/') ? (
        <video src={url} controls preload="metadata" onError={onError} />
      ) : null}
      {failed ? <p role="alert">媒体不可用，请刷新资料。</p> : null}
      <a href={url} download={asset.key}>
        下载媒体
      </a>
    </div>
  )
}
function Actions({ item, resources }: { item: BundleResource; resources: Controls }) {
  const [name, rename] = useState(item.title)
  if (!resources.canWrite) return null
  if (item.visibility !== 'copy')
    return (
      <button
        className="os-button os-button--primary"
        disabled={resources.busy}
        onClick={() => resources.copy(item)}
      >
        复制到我的资料
      </button>
    )
  return (
    <form
      className={styles.bar}
      onSubmit={(e) => {
        e.preventDefault()
        resources.rename(item, name.trim())
      }}
    >
      <label className="os-field">
        副本名称
        <input
          className="os-input"
          required
          maxLength={512}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <button
        className="os-button os-button--primary"
        disabled={resources.busy || !name.trim() || name.trim() === item.title}
      >
        保存名称
      </button>
    </form>
  )
}
function Selected({ item, resources }: { item: BundleResource; resources: Controls }) {
  const { description, prompt } = item.payload
  return (
    <article className={styles.selected}>
      <small>
        {scopeNames[item.visibility]} · 来源版本 {item.version}
      </small>
      <h3>{item.title}</h3>
      {typeof description === 'string' ? <p>{description}</p> : null}
      {typeof prompt === 'string' ? <p>{prompt}</p> : null}
      <Preview item={item} resources={resources} />
      <Actions item={item} resources={resources} />
    </article>
  )
}
export function BundleShelf({ detail }: { detail: WorkbenchDetail }) {
  const resources = useResources(detail)
  const { items, busy, error, selected } = resources
  if (!items?.length && !error) return null
  return (
    <section className={styles.shelf} aria-label="随包资料" aria-busy={busy}>
      <div className={styles.bar}>
        <h2>随包资料</h2>
        <button
          className="os-button os-button--ghost os-button--small"
          disabled={busy}
          onClick={resources.reload}
        >
          刷新资料
        </button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {items?.length ? (
        <details>
          <summary>浏览资料</summary>
          <p>共享原件只读。复制后可独立使用，其他成员看不到你的副本。</p>
          <div className={styles.body}>
            <Catalog items={items} resources={resources} />
            {selected ? (
              <Selected key={selected.id + ':' + selected.revision} item={selected} resources={resources} />
            ) : (
              <p>选择一项查看详情。</p>
            )}
          </div>
        </details>
      ) : null}
    </section>
  )
}
