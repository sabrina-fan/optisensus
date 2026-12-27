'use client'
import { useState, useMemo, type ReactNode } from 'react'
import { bundleClient, type BundleSummary, type BundleResource } from '../../../lib/bundles.ts'
import { projectEditorHref } from '../../../lib/editor-delivery-model.ts'
import styles from './cy-bundle.module.css'

type Action = { label: string; apply: (item: BundleResource) => Promise<string>; disabled?: boolean }
type Props = {
  workspaceId: string
  kind: 'cy-style' | 'cy-sound' | 'cy-guide'
  projectId?: string
  disabled?: boolean
  controls?: ReactNode
  actions?: (item: BundleResource) => Action[]
}
const labels = { 'cy-style': '随包风格', 'cy-sound': '随包声音', 'cy-guide': '选镜分类说明' }
const kinds: Record<string, string> = {
  style: '风格',
  effect: '效果',
  engine: '引擎 · 仅说明',
  reference: '参考',
}
const origins: Record<string, string> = {
  illustration: '示意',
  source: '原库',
  catalog: '图鉴',
  native: '原生',
  official: '官方',
  adapted: '近似演示',
  'hub-example': '本地演示',
}
function text(v: unknown) {
  return typeof v === 'string' ? v : ''
}
function StyleMeta({ item }: { item: BundleResource }) {
  const p = item.payload
  const refs = p.attachments as Record<string, unknown[]> | undefined
  return (
    <>
      <small>
        {p.editable === true ? '可编辑排版 · ' + text(p.template) : '静态图鉴'}
        {text(p.implementation) && ' · 适配 ' + text(p.implementation)}
        {text(p.effect) &&
          ' · 片段 ' + text(p.effect) + ' ' + Number(p.minSeconds) + '–' + Number(p.maxSeconds) + ' 秒'}
      </small>
      {refs && (
        <small>
          来源 {refs.source?.length ?? 0} · 说明文件 {refs.guide?.length ?? 0} · 不执行原包脚本
        </small>
      )}
    </>
  )
}
function Details({ item, workspaceId }: { item: BundleResource; workspaceId: string }) {
  const p = item.payload
  const url = (key: string) => bundleClient(workspaceId, 'cy').mediaURL(item.id, key)
  const has = (key: string) => item.media.some((m) => m.key === key)

  return (
    <>
      <strong>
        {item.title} · v{item.version}
      </strong>
      <small>{item.key} · 工作台共享</small>
      {item.kind === 'cy-style' && (
        <>
          <span>
            {text(p.library)} / {kinds[text(p.kind)]} · {text(p.family)}
          </span>
          {has('poster') && (
            <figure>
              <img src={url('poster')} alt={item.title} />
              <figcaption>{origins[text(p.coverSource)]}封面</figcaption>
            </figure>
          )}
          {has('preview') && (
            <figure>
              <video controls preload="metadata" src={url('preview')} />
              <figcaption>
                {origins[text(p.previewSource)]}样片 · {p.referenceAllowed === true ? '可作参考' : '仅演示'}
              </figcaption>
            </figure>
          )}
          <StyleMeta item={item} />
        </>
      )}
      {item.kind === 'cy-sound' && (
        <>
          <span>
            {text(p.author)} · {text(p.license)} · 动作音效
          </span>
          <small>{text(p.source)}</small>
          {p.license === 'CC0-1.0' && has('audio') && <audio controls preload="none" src={url('audio')} />}
        </>
      )}
      {Array.isArray(p.categories) && <strong>{p.categories.map(text).join(' · ')}</strong>}
      <p>{text(p.note)}</p>
    </>
  )
}
function Results({
  rows,
  select,
  busy,
  id,
}: {
  rows: BundleSummary[]
  select: (r: BundleSummary) => void
  busy: boolean
  id: string | undefined
}) {
  const [limit, more] = useState(12)
  return (
    <div className={styles.results}>
      {rows.slice(0, limit).map((row) => (
        <button
          type="button"
          disabled={busy}
          key={row.id}
          aria-pressed={id === row.id}
          onClick={() => select(row)}
        >
          {row.title}
          <small>{row.key}</small>
        </button>
      ))}
      {limit < rows.length && (
        <button type="button" onClick={() => more(limit + 24)}>
          再看 24 项
        </button>
      )}
    </div>
  )
}
export function CyBundlePicker(props: Props) {
  return <Picker key={props.workspaceId + props.kind} {...props} />
}
function usePicker({ workspaceId, kind }: Props) {
  const [query, setQuery] = useState('')
  const [rows, list] = useState<BundleSummary[]>([])
  const [writable, allow] = useState(false)
  const [item, show] = useState<BundleResource>()
  const [busy, setBusy] = useState(false)
  const [message, notice] = useState('')
  const api = bundleClient(workspaceId, 'cy')
  async function run(fn: () => Promise<string>) {
    if (busy) return
    setBusy(true)
    notice('')
    try {
      notice(await fn())
    } catch (e) {
      show(undefined)
      notice(e instanceof Error ? e.message : '读取失败，请刷新')
    } finally {
      setBusy(false)
    }
  }
  function load() {
    void run(async () => {
      show(undefined)
      list([])
      allow(false)
      const data = await api.list()
      const found = data.items.filter(
        (r) => r.source === 'cy' && r.kind === kind && r.visibility === 'shared',
      )
      list(found)
      allow(data.canWrite)
      if (kind === 'cy-guide' && found[0]) show(await current(found[0]))
      return found.length ? '' : '暂无已发布资料'
    })
  }
  async function current(r: BundleSummary) {
    const result = await api.detail(r.id)
    if (
      result.source !== 'cy' ||
      result.visibility !== 'shared' ||
      result.kind !== kind ||
      result.version !== r.version ||
      result.key !== r.key
    )
      throw new Error('资料已变化，请刷新')
    return result
  }
  const matches = useMemo(
    () => rows.filter((r) => (r.key + ' ' + r.title).toLowerCase().includes(query.trim().toLowerCase())),
    [rows, query],
  )
  return { query, setQuery, writable, item, show, busy, message, notice, run, load, current, matches }
}
function Search({ state, kind }: { state: ReturnType<typeof usePicker>; kind: Props['kind'] }) {
  const { query, setQuery, busy, show, notice, load, matches } = state
  return (
    <div className={styles.tools}>
      {kind !== 'cy-guide' && (
        <input
          type="search"
          aria-label={'搜索' + labels[kind]}
          placeholder="输入标题或标识"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            show(undefined)
            notice('')
          }}
          disabled={busy}
        />
      )}
      <span>{matches.length} 项</span>
      <button type="button" disabled={busy} onClick={load}>
        刷新目录
      </button>
    </div>
  )
}
function SoundLink({ workspaceId, projectId, kind }: Props) {
  if (kind !== 'cy-sound' || !projectId) return null
  return (
    <p>
      在此试听。替换动作音效或已授权的项目配乐，需要先建立剪辑时间线。
      <a href={projectEditorHref(workspaceId, projectId) + '#project-sound'}>进入本项目混音</a>
    </p>
  )
}
function Picker(props: Props) {
  const { workspaceId, kind, disabled, controls, actions } = props
  const state = usePicker(props)
  const { query, writable, item, show, busy, message, run, load, current, matches } = state
  return (
    <details
      data-testid={kind}
      className={styles.picker}
      onToggle={(e) => {
        if (e.currentTarget.open) load()
        else show(undefined)
      }}
    >
      <summary>{labels[kind]}</summary>
      <Search state={state} kind={kind} />
      <SoundLink {...props} />
      <div className={styles.columns}>
        {kind !== 'cy-guide' && (
          <Results
            key={query}
            rows={matches}
            busy={busy}
            id={item?.id}
            select={(r) =>
              void run(async () => {
                show(await current(r))
                return ''
              })
            }
          />
        )}
        {item && (
          <div className={styles.detail} key={item.id}>
            <Details item={item} workspaceId={workspaceId} />
            {writable && actions && (
              <fieldset disabled={disabled || busy}>
                {controls}
                {actions(item).map((a) => (
                  <button
                    className="os-button os-button--primary"
                    type="button"
                    key={a.label}
                    disabled={a.disabled}
                    onClick={() => void run(async () => a.apply(await current(item)))}
                  >
                    {a.label}
                  </button>
                ))}
              </fieldset>
            )}
          </div>
        )}
      </div>
      <div role="status">{busy ? '正在核对资料…' : message}</div>
    </details>
  )
}
