'use client'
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
      <Actions item={item} tools={tools} />
    </>
  )
}
export function Catalog({
  workspaceId,
  workbench,
  projects,
}: {
  workspaceId: string
  workbench: WorkbenchKind
  projects: ProjectSummary[]
}) {
  const api = useMemo(() => ({ workspaceId, workbench }), [workspaceId, workbench])
  const read = useMemo(
    () => (signal: AbortSignal) => list(workspaceId, workbench, signal),
    [workspaceId, workbench],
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
    <main className="catalog">
      <header>Optisensus　/　素材中心</header>
      <h1>个人库</h1>
      <div role="status">
        {!result ? (
          '正在读取个人库…'
        ) : !result.ok ? (
          <>
            {result.message}
            <button onClick={reload}>重试</button>
          </>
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
      <SavePanel tools={tools} />
      <output>{tools.message}</output>
      {data && (
        <Directory entries={filterEntries(data.entries, query)} tools={tools} id={id} select={select} />
      )}
    </main>
  )
}

function describeList({ entries, preflight: { unresolved } }: CatalogList) {
  return entries.length + ' 项 · 仅自己可见' + (unresolved ? ' · ' + unresolved + ' 项归属待核实' : '')
}

function Directory({
  entries,
  tools,
  id,
  select,
}: {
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
        ) : (
          '个人库暂无素材，请先在工作台加入素材。'
        )}
      </article>
    </section>
  )
}
