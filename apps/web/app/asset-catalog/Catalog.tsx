'use client'
import { PublicOptions } from './Publish.tsx'
import { useEffect, useMemo, useState } from 'react'
import { list, detail, describeEntry, filterEntries, sourceLabel } from '../../lib/asset-catalog-client.ts'
import type { CatalogResult, CatalogList, CatalogEntry } from '../../lib/asset-catalog-types.ts'
import { useActions, Actions, SavePanel, type Tools } from './Actions.tsx'
import type { WorkbenchKind, ProjectSummary } from '../../lib/workbench-model.ts'

function useRead<T>(read: (signal: AbortSignal) => Promise<CatalogResult<T>>) {
  const [revision, retry] = useState(0)
  const [result, set] = useState<CatalogResult<T>>()
  useEffect(() => {
    const controller = new AbortController()
    void read(controller.signal).then((value) => {
      if (!controller.signal.aborted) set(value)
    })
    return () => controller.abort()
  }, [revision, read])
  return {
    result,
    reload: () => {
      set(undefined)
      retry((v) => v + 1)
    },
  }
}
function referenceHref({ workspaceId, workbench }: Tools['api'], id?: string) {
  const query = new URLSearchParams({ workspaceId, workbench })
  if (id) query.set('id', id)
  return '/asset-catalog/reference?' + query.toString()
}
function Detail({ tools, id }: { tools: Tools; id: string }) {
  const { api } = tools
  const read = useMemo(
    () => (signal: AbortSignal) => detail(api.workspaceId, api.workbench, id, signal),
    [id, api],
  )
  const { result, reload } = useRead<CatalogEntry>(read)
  if (!result) return <>正在读取详情…</>
  if (!result.ok)
    return (
      <>
        {result.message}
        <button onClick={reload}>重试</button>
      </>
    )
  const item = result.data
  return (
    <>
      <small>{sourceLabel(item)}</small>
      <h2>{item.title}</h2>
      <p>{item.content ?? '文件版本 ' + item.version}</p>
      {item.isReference && !item.public && !item.favorite && (
        <a href={referenceHref(api, item.id)}>查看原始资料</a>
      )}
      <PublicOptions item={item} tools={tools} />
      <Actions item={item} tools={tools} />
    </>
  )
}
type Props = { canWrite: boolean; workspaceId: string; workbench: WorkbenchKind; projects: ProjectSummary[] }
export function Catalog(props: Props) {
  const [shared, change] = useState(false)
  return (
    <main className="catalog">
      <header>Optisensus　/　素材中心</header>
      <h1>素材中心</h1>
      <div className="actions">
        <button aria-pressed={!shared} onClick={() => change(false)}>
          个人库
        </button>
        <button aria-pressed={shared} onClick={() => change(true)}>
          平台公共库
        </button>
      </div>
      <Library key={String(shared)} {...props} shared={shared} />
    </main>
  )
}
function Library({ canWrite, workspaceId, workbench, projects, shared }: Props & { shared: boolean }) {
  const api = useMemo(() => ({ workspaceId, workbench, canWrite }), [workspaceId, workbench, canWrite])
  const read = useMemo(
    () => (signal: AbortSignal) => list(workspaceId, workbench, signal, shared ? 'public' : 'private'),
    [workspaceId, workbench, shared],
  )
  const { result, reload } = useRead<CatalogList>(read)
  const [id, select] = useState('')
  const writable = useMemo(() => projects.filter((p) => p.canWrite), [projects])
  const tools = useActions(api, writable, () => {
    select('')
    reload()
  })
  const [query, search] = useState('')
  const data = result?.ok ? result.data : undefined
  return (
    <>
      <div role="status">
        {!result ? (
          '正在读取素材…'
        ) : !result.ok ? (
          <>
            {result.message}
            <button onClick={reload}>重试</button>
          </>
        ) : shared ? (
          result.data.entries.length + ' 项 · 平台用户可见'
        ) : (
          describeList(result.data)
        )}
      </div>
      <input
        aria-label="搜索素材"
        type="search"
        value={query}
        placeholder="搜索标题、分类或标签"
        onChange={(e) => {
          search(e.target.value)
          select('')
        }}
      />
      {!shared && canWrite && <a href={referenceHref(api)}>登记对标资料</a>}
      {!shared && <SavePanel tools={tools} />}
      <output>{tools.message}</output>
      {data && (
        <Directory
          shared={shared}
          entries={filterEntries(data.entries, query)}
          tools={tools}
          id={id}
          select={select}
        />
      )}
    </>
  )
}

function describeList({ entries, preflight }: CatalogList) {
  const unresolved = preflight?.unresolved
  return entries.length + ' 项 · 仅自己可见' + (unresolved ? ' · ' + unresolved + ' 项归属待核实' : '')
}

function Directory({
  shared,
  entries,
  tools,
  id,
  select,
}: {
  shared: boolean
  entries: CatalogEntry[]
  tools: Tools
  id: string
  select: (id: string) => void
}) {
  return (
    <section>
      <nav aria-label="素材">
        {entries.map((item) => (
          <button
            key={item.id}
            aria-label={item.title}
            aria-pressed={item.id === id}
            onClick={() => select(item.id)}
          >
            {item.title}
            <small>{describeEntry(item)}</small>
          </button>
        ))}
      </nav>
      <article aria-live="polite">
        {id ? (
          <Detail key={id} tools={tools} id={id} />
        ) : entries.length ? (
          '选择左侧素材查看详情'
        ) : shared ? (
          '公共库暂无素材'
        ) : (
          '个人库暂无素材，请先在工作台加入素材。'
        )}
      </article>
    </section>
  )
}
