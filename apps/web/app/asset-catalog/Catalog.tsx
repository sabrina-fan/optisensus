'use client'
import { useEffect, useMemo, useState } from 'react'
import { list, detail, describeEntry } from '../../lib/asset-catalog-client.ts'
import type { CatalogResult, CatalogList, CatalogEntry } from '../../lib/asset-catalog-types.ts'
import type { WorkbenchKind } from '../../lib/workbench-model.ts'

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
function Detail({ api, id }: { api: { workspaceId: string; workbench: WorkbenchKind }; id: string }) {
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
      <small>无限画布 · 仅自己可见</small>
      <h2>{item.title}</h2>
      <p>{item.content ?? '文件版本 ' + item.version}</p>
    </>
  )
}
export function Catalog({ workspaceId, workbench }: { workspaceId: string; workbench: WorkbenchKind }) {
  const api = useMemo(() => ({ workspaceId, workbench }), [workspaceId, workbench])
  const read = useMemo(
    () => (signal: AbortSignal) => list(workspaceId, workbench, signal),
    [workspaceId, workbench],
  )
  const { result, reload } = useRead<CatalogList>(read)
  const [id, select] = useState('')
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
      {data && (
        <section>
          <nav aria-label="素材">
            {data.entries.map((item) => (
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
              <Detail key={id} api={api} id={id} />
            ) : data.entries.length ? (
              '选择左侧素材查看详情'
            ) : (
              '个人库暂无素材，请先在工作台加入素材。'
            )}
          </article>
        </section>
      )}
    </main>
  )
}

function describeList({ entries, preflight: { unresolved } }: CatalogList) {
  return entries.length + ' 项 · 仅自己可见' + (unresolved ? ' · ' + unresolved + ' 项归属待核实' : '')
}
