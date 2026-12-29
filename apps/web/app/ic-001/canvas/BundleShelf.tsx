import { BundleDirectory } from './BundleDirectory.tsx'
import { BundleDraft } from './BundleDraft.tsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { bundleClient, type BundleSummary, type BundleResource } from '../../../lib/bundles.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { UE_BUNDLE_MODEL_FILE, ueBundleModelOf } from '../../../lib/ue-bundle-model.ts'
import type { CanvasProjectOption } from './canvas-archive-model.ts'
import { boardFile } from './bundle-archive.ts'
import styles from './CanvasArchive.module.css'
import shelf from './BundleShelf.module.css'

type Options = {
  catalog: ReturnType<typeof useBundleCatalog>
  director: ReactNode
  workspace: string
  projects: readonly CanvasProjectOption[]
  disabled: boolean
  copy: (load: () => Promise<File>) => Promise<void>
}
const groups = new Map([
  ['ic-canvas', '画布'],
  ['ic-script', '文案成片'],
  ['ic-pet', '宠物复刻'],
  ['ic-depth', '深度捕捉'],
  ['ic-remake', '逐镜复刻'],
  ['ic-popost', 'Popost 视频'],
  ['ic-pages', 'Popost 图文'],
  ['ic-hypit', 'Hypit'],
  ['ic-showcase', '展示'],
  ['ic-director', '导演台'],
  ['ic-model', '模型'],
  ['ic-lesson', '教程'],
  ['ic-guide', '指南'],
  ['ic-directory', '内置资源索引'],
])
function labelText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function Materials({ row, workspace }: { row: BundleResource; workspace: string }) {
  const labels = asRecord(row.payload.labels)
  const media = row.media.filter((m) => !m.contentType.startsWith('model/'))
  if (!media.length) return null
  return (
    <div className={shelf.materials}>
      {media.map((m) => {
        const url = bundleClient(workspace, 'ic').mediaURL(row.id, m.key)
        const label = labelText(labels?.[m.key]) || m.key
        return (
          <figure key={m.key}>
            {m.contentType.startsWith('video/') ? (
              <video controls preload="none" src={url} aria-label={label} />
            ) : m.contentType.startsWith('audio/') ? (
              <audio controls preload="none" src={url} aria-label={label} />
            ) : (
              <img loading="lazy" src={url} alt={label} />
            )}
            <figcaption>{label}</figcaption>
          </figure>
        )
      })}
    </div>
  )
}

function ModelDetails({ row, workspace }: { row: BundleResource; workspace: string }) {
  const model = ueBundleModelOf(row)
  if (!model) return <p role="alert">模型名称、摘要或许可信息与内部登记不一致，已阻止下载。</p>
  const href = bundleClient(workspace, 'ic').mediaURL(row.id, 'model')
  return (
    <section aria-label="共享模型信息">
      <p>
        <a href={href} download={UE_BUNDLE_MODEL_FILE}>
          下载受控原件
        </a>
      </p>
      <p>
        <b>作者</b> {model.author}
      </p>
      <p>
        <b>来源</b>{' '}
        <a href={model.source} target="_blank" rel="noopener noreferrer">
          Sketchfab
        </a>{' '}
        · {model.source}
      </p>
      <p>
        <b>许可</b>{' '}
        <a href={model.licenseUrl} target="_blank" rel="noopener noreferrer">
          {model.license}
        </a>{' '}
        · {model.licenseUrl}
      </p>
      <p>
        <b>内部授权</b> {model.usage}
      </p>
      <p>
        <b>文件</b> GLB · {model.bytes} 字节
      </p>
      <p>
        <b>SHA-256</b> <code>{model.sha256}</code>
      </p>
      <p>请在登录后的可编辑画布中进入三维导演台，将该模型添加到工程。</p>
    </section>
  )
}

function ProjectSummary({ value, mediaCount }: { value: unknown; mediaCount: number }) {
  const project = asRecord(value)
  if (!project || !Array.isArray(project.nodes) || !Array.isArray(project.connections)) return null
  return (
    <>
      <p>
        {project.nodes.length} 个节点 · {project.connections.length} 条连线 · {mediaCount} 份媒体
      </p>
      <details>
        <summary>节点与提示词</summary>
        {project.nodes.map((v: unknown, i: number) => {
          const node = asRecord(v)
          const meta = asRecord(node?.metadata)
          return (
            <p key={i}>
              <b>{labelText(node?.title)}</b> {labelText(meta?.content) || labelText(meta?.prompt)}
            </p>
          )
        })}
      </details>
    </>
  )
}

function Content({
  row,
  workspace,
  director,
}: Pick<Options, 'workspace' | 'director'> & { row: BundleResource }) {
  const docs = asRecord(row.payload.documents)
  return (
    <>
      <h3>{row.title}</h3>
      <small>
        {row.source === 'tutorial' ? '补充教程' : '无限画布'} · v{row.version} · 只读
        {row.payload.timeSource === 'copy' ? ' · 原件无日期，复制时记录副本时间' : ''}
      </small>
      <ProjectSummary value={row.payload.project} mediaCount={row.media.length} />
      {typeof row.payload.referenceStatus === 'string' && <p>{row.payload.referenceStatus}</p>}
      {row.kind === 'ic-director' && director}
      {row.kind === 'ic-model' && <ModelDetails row={row} workspace={workspace} />}
      {row.kind === 'ic-directory' && <p>内部检索，仅列元数据。未载入模板代码、音效或字体文件。</p>}
      {docs &&
        Object.entries(docs).map(([title, content]) => (
          <Document key={row.id + title} row={row} title={title} content={content} />
        ))}
      <Materials row={row} workspace={workspace} />
    </>
  )
}

function Document({ row, title, content }: { row: BundleResource; title: string; content: unknown }) {
  if (row.source === 'ic' && row.kind === 'ic-directory' && (title === '社区模板' || title === '视频示例')) {
    return <BundleDirectory title={title} content={content} version={row.version} />
  }
  return (
    <details>
      <summary>{title}</summary>
      <pre>{typeof content === 'string' ? content : JSON.stringify(content, null, 2)}</pre>
    </details>
  )
}

type CatalogProps = {
  items: BundleSummary[]
  busy: boolean
  row: BundleResource | undefined
  refresh: () => void
  select: (id: string) => void
}
function Catalog({ items, busy, row, refresh, select }: CatalogProps) {
  return (
    <div className={shelf.list}>
      <button type="button" className={styles.button} disabled={busy} onClick={refresh}>
        刷新资料
      </button>
      {!busy && !items.length && <p>暂无已发布资料</p>}
      {Array.from(groups, ([kind, label]) => {
        const entries = items.filter((x) => x.kind === kind)
        return entries.length ? (
          <section key={kind}>
            <h3>{label}</h3>
            {entries.map((x) => (
              <button
                type="button"
                key={x.id}
                className={[styles.canvasItem, row?.id === x.id ? styles.canvasItemActive : null].join(' ')}
                disabled={busy}
                onClick={() => select(x.id)}
              >
                {x.title}
              </button>
            ))}
          </section>
        ) : null
      })}
    </div>
  )
}

function Related({
  row,
  items,
  busy,
  select,
}: Pick<CatalogProps, 'items' | 'busy' | 'select'> & { row: BundleResource }) {
  const board = items.find(
    (x) =>
      x.kind === 'ic-canvas' &&
      x.source === row.source &&
      x.version === row.version &&
      x.key === row.payload.canvasKey,
  )
  if (!board) return null
  return (
    <button type="button" disabled={busy} className={styles.button} onClick={() => select(board.id)}>
      查看对应画布
    </button>
  )
}

// 首次创建画布会切换到编辑区布局，目录选择保留在当前工作空间。
export function useBundleCatalog(workspace: string) {
  const [canWrite, setCanWrite] = useState(false)
  const [open, setOpen] = useState(false)
  const focusAfterCreate = useRef(false)
  const [items, setItems] = useState<BundleSummary[]>([])
  const [row, setRow] = useState<BundleResource>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const client = bundleClient(workspace, 'ic')
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : '请刷新后重试。')
      setRow(undefined)
    } finally {
      setBusy(false)
    }
  }
  function select(id: string) {
    void run(async () => setRow(await client.detail(id)))
  }
  function refresh() {
    setRow(undefined)
    setItems([])
    void run(async () => {
      const result = await client.list()
      setCanWrite(result.canWrite)
      setItems(result.items.filter((x) => groups.has(x.kind) && x.visibility !== 'copy'))
    })
  }
  return { canWrite, open, setOpen, focusAfterCreate, client, run, refresh, items, busy, row, select, error }
}

export function BundleShelf(options: Options) {
  const { workspace, disabled, copy, catalog } = options
  const panel = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (location.hash === '#ic-data' && panel.current) panel.current.open = true
  }, [])
  const { client, run, refresh, items, busy, row, select, error } = catalog
  return (
    <details
      id="ic-data"
      ref={panel}
      open={catalog.open}
      className={shelf.box}
      onToggle={(e) => {
        const next = e.currentTarget.open
        if (next === catalog.open) return
        catalog.setOpen(next)
        if (!next) catalog.focusAfterCreate.current = false
        if (next) refresh()
      }}
    >
      <summary>随包创作资料</summary>
      <div className={shelf.grid}>
        <Catalog items={items} busy={busy} row={row} refresh={refresh} select={select} />
        <div className={shelf.detail}>
          {error && <p role="alert">{error}</p>}
          {busy && <p role="status">正在核对资料…</p>}
          {!row && !error && !busy && <p>选择一份资料查看原件。教学指令仅供阅读。</p>}
          {row && (
            <>
              {row.kind === 'ic-canvas' && (
                <button
                  className={styles.button}
                  type="button"
                  disabled={disabled || busy}
                  onClick={() =>
                    void run(() => copy(async () => boardFile(workspace, await client.detail(row.id))))
                  }
                >
                  复制到我的画布
                </button>
              )}
              <Related row={row} items={items} busy={busy} select={select} />
              <BundleDraft key={row.id} {...options} row={row} />
              <Content row={row} workspace={workspace} director={busy ? null : options.director} />
            </>
          )}
        </div>
      </div>
    </details>
  )
}
