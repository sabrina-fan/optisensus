'use client'
import { mountFileIntake } from '../../lib/file-intake/control.ts'
import { useEffect, useRef, useState } from 'react'
import { createIntent, save, select, remove } from '../../lib/asset-catalog-client.ts'
import type { CatalogEntry, CatalogResult, CatalogScope } from '../../lib/asset-catalog-types.ts'
import { loadAssetPanel } from '../../lib/integration-request.ts'
import type { AssetSummary } from '../../lib/integration-types.ts'
import type { ProjectSummary } from '../../lib/workbench-model.ts'

type Action = (requestId: string, signal: AbortSignal) => Promise<CatalogResult<unknown>>
export function useActions(
  api: CatalogScope & { canWrite: boolean },
  projects: ProjectSummary[],
  refresh: () => void,
) {
  const [message, report] = useState('')
  const [intent] = useState(createIntent)
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])
  async function run(key: unknown, action: Action, success: string, reload = true) {
    if (current.current) return
    const controller = new AbortController()
    current.current = controller
    report('正在处理…')
    try {
      const result = await action(intent.for(key), controller.signal)
      if (controller.signal.aborted) return
      if (!result.ok) {
        report(result.message)
        return
      }
      intent.reset()
      report(success)
      if (reload) refresh()
    } finally {
      current.current = null
    }
  }
  return { api, projects, run, message, report, refresh }
}
export type Tools = ReturnType<typeof useActions>
function options(projects: ProjectSummary[]) {
  return projects.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
    </option>
  ))
}
export function SavePanel({ tools }: { tools: Tools }) {
  const { projects } = tools
  const { projectId, choose, assets, index, pick, category, edit, reset, browse, store } =
    useProjectAssets(tools)
  if (!projects.length) return null
  return (
    <>
      <div className="actions">
        <select
          aria-label="来源项目"
          value={projectId}
          onChange={(e) => {
            reset()
            choose(e.target.value)
          }}
        >
          {options(projects)}
        </select>
        <button onClick={() => void browse()}>查看项目素材</button>
        <select aria-label="项目素材" value={index} onChange={(e) => pick(Number(e.target.value))}>
          {assets.map((a, i) => (
            <option key={a.id} value={i}>
              {a.name}
            </option>
          ))}
        </select>
        <input
          aria-label="素材分类"
          value={category}
          placeholder="分类（可选）"
          onChange={(e) => edit(e.target.value)}
        />
        <button disabled={!assets.length} onClick={store}>
          另存到个人库
        </button>
      </div>
      <FileIntake tools={tools} projectId={projectId} />
    </>
  )
}
export function Actions({ item, tools }: { item: CatalogEntry; tools: Tools }) {
  const { api, projects, run } = tools
  const [project, choose] = useState(projects[0]?.id ?? '')
  if (!api.canWrite) return null
  function useItem() {
    void run(
      ['select', item.id, project],
      (key, signal) => select(api, item.id, project, key, signal),
      '已加入目标项目',
      false,
    )
  }
  function drop() {
    if (window.confirm('将「' + item.title + '」移出个人库？已有项目副本会保留。'))
      void run(['remove', item.id], (key, signal) => remove(api, item.id, key, signal), '已移出个人库')
  }
  return (
    <>
      {projects.length > 0 && item.rights?.reference && (
        <>
          <select aria-label="目标项目" value={project} onChange={(e) => choose(e.target.value)}>
            {options(projects)}
          </select>
          <button onClick={useItem}>选用固定版本</button>
        </>
      )}
      {item.managed && !item.publishedId && <button onClick={drop}>移出个人库</button>}
    </>
  )
}

function useProjectAssets(tools: Tools) {
  const { projects, api, run, report } = tools
  const [projectId, choose] = useState(projects[0]?.id ?? '')
  const [assets, set] = useState<AssetSummary[]>([])
  const [index, pick] = useState(0)
  const [category, edit] = useState('')
  const fetchRef = useRef<AbortController | null>(null)
  useEffect(() => () => fetchRef.current?.abort(), [])
  function reset() {
    fetchRef.current?.abort()
    pick(0)
    set([])
  }
  async function browse() {
    reset()
    const controller = new AbortController()
    fetchRef.current = controller
    const result = await loadAssetPanel({ ...api, projectId }, controller.signal)
    if (controller.signal.aborted) return
    if (result.kind !== 'data') {
      report('项目素材读取失败，请重试')
      return
    }
    const available = result.data.assets.filter((item) => item.currentVersion)
    set(available)
    report(available.length ? '' : '项目暂无可保存的素材')
  }
  function store() {
    const asset = assets[index]
    if (!asset?.currentVersion) return
    const input = {
      assetId: asset.id,
      version: asset.currentVersion.versionId,
      projectId,
      category,
      title: asset.name,
    }
    void run(input, (requestId, signal) => save(api, { ...input, requestId }, signal), '已保存到个人库')
  }
  return { projectId, choose, assets, index, pick, category, edit, reset, browse, store }
}

function FileIntake({ tools, projectId }: { tools: Tools; projectId: string }) {
  const root = useRef<HTMLDivElement>(null)
  const refresh = useRef(tools.refresh)
  useEffect(() => {
    refresh.current = tools.refresh
  }, [tools.refresh])
  const { workspaceId, workbench } = tools.api
  useEffect(() => {
    if (!root.current || !projectId) return
    return mountFileIntake(root.current, { workspaceId, workbench, projectId }, () => refresh.current())
  }, [workspaceId, workbench, projectId])
  return <div ref={root} />
}
